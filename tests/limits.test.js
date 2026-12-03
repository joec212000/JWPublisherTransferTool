// Run with: node tests/limits.test.js  (also run by tests/test_limits.py)
const assert = require('node:assert/strict');
const Limits = require('../static/limits.js');
const { LIMITS } = Limits;
const MB = 1024 * 1024;

const file = (name, size, type) => ({ name, size, type: type || '' });

const tests = {
  'a normal Hourglass export is accepted'() {
    assert.equal(Limits.checkJsonFile(file('hourglass-export.json', 3 * MB)), '');
  },
  'a file that is not .json is refused with the file name'() {
    assert.match(Limits.checkJsonFile(file('notes.pdf', 1000)), /notes\.pdf is not a JSON file/);
  },
  'an empty file is refused'() {
    assert.match(Limits.checkJsonFile(file('a.json', 0)), /is empty/);
  },
  'a JSON file over the limit says its size and the limit'() {
    const message = Limits.checkJsonFile(file('big.json', LIMITS.jsonMaxBytes + 1));
    assert.match(message, /big\.json is 25 MB/);
    assert.match(message, /larger than the 25 MB/);
  },
  'exactly at the limit is accepted'() {
    assert.equal(Limits.checkJsonFile(file('a.json', LIMITS.jsonMaxBytes)), '');
  },
  'text that is not an object is refused before parsing'() {
    assert.equal(Limits.checkJsonText('  {"a":1}'), '');
    assert.match(Limits.checkJsonText('<html>'), /The file is not JSON/);
    assert.match(Limits.checkJsonText(''), /not JSON/);
    assert.match(Limits.checkJsonText('[1,2]'), /not JSON/);
  },
  'too many publishers or records is refused'() {
    assert.equal(Limits.checkJsonShape({ publishers: new Array(300).fill({}), reports: [] }), '');
    assert.match(Limits.checkJsonShape({ publishers: new Array(LIMITS.jsonMaxPublishers + 1).fill(0) }), /5,000 this tool will open/);
    assert.match(Limits.checkJsonShape({ publishers: [], reports: new Array(LIMITS.jsonMaxRecords + 1).fill(0) }), /reports/);
  },
  'shape check ignores missing lists'() {
    assert.equal(Limits.checkJsonShape({}), '');
    assert.equal(Limits.checkJsonShape(null), '');
  },

  'PDFs are accepted and named problems are reported separately'() {
    const incoming = [
      file('a.pdf', 100), file('B.PDF', 100), file('c.txt', 100), file('empty.pdf', 0),
      file('huge.pdf', LIMITS.pdfMaxFileBytes + 1),
    ];
    const { accepted, problems } = Limits.checkPdfQueue([], incoming);
    assert.deepEqual(accepted.map(f => f.name), ['a.pdf', 'B.PDF']);
    assert.equal(problems.length, 3);
    assert.match(problems.join('\n'), /Skipped: c\.txt/);
    assert.match(problems.join('\n'), /Empty file skipped: empty\.pdf/);
    assert.match(problems.join('\n'), /Too large .*: huge\.pdf \(25\.0 MB|huge\.pdf \(25 MB/);
  },
  'a PDF with no .pdf name but the right type is accepted'() {
    const { accepted } = Limits.checkPdfQueue([], [file('printout', 10, 'application/pdf')]);
    assert.equal(accepted.length, 1);
  },
  'adding the same file again is ignored without a message'() {
    const first = file('a.pdf', 100);
    const { accepted, problems } = Limits.checkPdfQueue([first], [file('a.pdf', 100), file('a.pdf', 200)]);
    assert.deepEqual(accepted.map(f => f.size), [200]);
    assert.deepEqual(problems, []);
  },
  'the file count limit applies across batches'() {
    const queued = Array.from({ length: LIMITS.pdfMaxFiles - 1 }, (_, i) => file(`q${i}.pdf`, 10));
    const { accepted, problems } = Limits.checkPdfQueue(queued, [file('x.pdf', 10), file('y.pdf', 10), file('z.pdf', 10)]);
    assert.equal(accepted.length, 1);
    assert.match(problems.join('\n'), /Only 40 PDFs can be read at once. 2 more were skipped/);
  },
  'the total size limit applies across batches'() {
    const queued = [file('q.pdf', LIMITS.pdfMaxTotalBytes - 10)];
    const { accepted, problems } = Limits.checkPdfQueue(queued, [file('small.pdf', 5), file('next.pdf', 50)]);
    assert.deepEqual(accepted.map(f => f.name), ['small.pdf']);
    assert.match(problems.join('\n'), /together are over 150 MB. 1 file was skipped/);
  },

  'PDF header detection tolerates leading junk but not other formats'() {
    assert.equal(Limits.looksLikePdf(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), true);
    assert.equal(Limits.looksLikePdf(Uint8Array.from([...Buffer.from('\n\n  %PDF-1.7')])), true);
    assert.equal(Limits.looksLikePdf(Uint8Array.from([...Buffer.from('<html>not a pdf</html>')])), false);
    assert.equal(Limits.looksLikePdf(new Uint8Array(0)), false);
  },

  'pdf.js errors become plain sentences'() {
    assert.equal(Limits.explainPdfError({ name: 'PasswordException' }), 'it is password protected.');
    assert.match(Limits.explainPdfError({ name: 'InvalidPDFException' }), /damaged or is not really a PDF/);
    assert.match(Limits.explainPdfError({ name: 'TooManyPages', message: 'it has 400 pages.' }), /400 pages/);
    assert.match(Limits.explainPdfError(new Error('boom')), /could not be read \(boom\)/);
    assert.match(Limits.explainPdfError(null), /could not be read/);
  },

  'sizes are written for people'() {
    assert.equal(Limits.formatBytes(512), '512 bytes');
    assert.equal(Limits.formatBytes(2048), '2 KB');
    assert.equal(Limits.formatBytes(3.5 * MB), '3.5 MB');
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`ok   ${name}`); }
  catch (error) { failed++; console.log(`FAIL ${name}\n     ${error.message}`); }
}
process.exit(failed ? 1 : 0);
