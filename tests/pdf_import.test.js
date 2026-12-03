// Run with: node tests/pdf_import.test.js  (also run by tests/test_pdf_import.py)
// Uses made-up data only.
const assert = require('node:assert/strict');
const PdfImport = require('../static/pdf-import.js');

const item = (text, x, y, width) => ({ text, x, y, width });

// A tiny S-21 page the way older pdf.js versions return it (label and colon apart)...
const split = [
  item('PUBLISHER RECORD', 200, 20),
  item('Name', 24, 64), item(':', 51, 64), item('Doe, Jane Q', 70, 64),
  item('Date of birth', 24, 77), item(':', 82, 77), item('1980-01-02', 100, 77),
];
// ...and the way newer versions return it (colon attached to the label).
const merged = [
  item('PUBLISHER RECORD', 200, 20),
  item('Name:', 24, 64, 30), item('Doe, Jane Q', 70, 64),
  item('Date of birth:', 24, 77, 55), item('1980-01-02', 100, 77),
];

const page = items => [{ fileName: 'x.pdf', pageNumber: 1, items }];

const tests = {
  'labels with an attached colon are split into label and colon'() {
    const out = PdfImport.normalizeItems([item('Name:', 24, 64, 30)]);
    assert.deepEqual(out.map(i => i.text), ['Name', ':']);
    assert.equal(out[0].x, 24);
    assert.ok(out[1].x > 24);
  },

  'items without a trailing colon are left alone'() {
    const input = [item('Name', 24, 64), item(':', 51, 64), item('Doe', 70, 64)];
    assert.deepEqual(PdfImport.normalizeItems(input), input);
  },

  'a lone colon is left alone'() {
    assert.deepEqual(PdfImport.normalizeItems([item(':', 5, 5)]).map(i => i.text), [':']);
  },

  'old and new pdf.js item layouts parse to the same publisher'() {
    const a = PdfImport.parseNwsPages(page(split));
    const b = PdfImport.parseNwsPages(page(merged));
    assert.equal(a.publishers.length, 1);
    assert.equal(b.publishers.length, 1);
    assert.deepEqual(b.publishers[0], a.publishers[0]);
    assert.equal(b.publishers[0].lastname, 'Doe');
    assert.equal(b.publishers[0].firstname, 'Jane');
    assert.equal(b.publishers[0].birth, '1980-01-02');
  },

  'parsing does not modify the page it was given'() {
    const input = page(merged);
    const before = JSON.stringify(input);
    PdfImport.parseNwsPages(input);
    assert.equal(JSON.stringify(input), before);
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`ok   ${name}`); }
  catch (error) { failed++; console.log(`FAIL ${name}\n     ${error.message}`); }
}
process.exit(failed ? 1 : 0);
