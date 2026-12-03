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


// Builds a small S-21 page: name, optional birth date, then one row per month.
// rows: [monthName, studies, hours, sharedChecked]
function s21Page(name, rows, extra = {}) {
  const items = [
    item('PUBLISHER RECORD', 200, 20),
    item('Name', 24, 64), item(':', 51, 64), item(name, 70, 64),
  ];
  if (extra.birth) items.push(item('Date of birth', 24, 77), item(':', 82, 77), item(extra.birth, 100, 77));
  if (extra.baptism) items.push(item('Date of Baptism', 24, 90), item(':', 90, 90), item(extra.baptism, 110, 90));
  items.push(item('Service Year', 24, 150), item('2025', 24, 160));
  rows.forEach(([month, studies, hours, shared], i) => {
    const y = 180 + i * 12;
    items.push(item(month, 10, y));
    if (shared) items.push(item('þ', 150, y));
    if (studies != null) items.push(item(String(studies), 250, y));
    if (hours != null) items.push(item(String(hours), 400, y));
  });
  return { fileName: extra.fileName || 'card.pdf', pageNumber: extra.pageNumber || 1, items };
}

const textsOf = list => list.map(entry => entry.text).join('\n');
const allNotes = review => review.general.concat(...review.publishers.map(entry => entry.notes));

const reviewTests = {
  'a complete S-21 with a person sheet missing gets only a note, no checks'() {
    const model = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', 3, 10]], { birth: '1980-01-02', baptism: '2000-05-06' }),
    ]);
    model.publishers[0].sex = 'Female';
    const review = PdfImport.reviewNotes(model);
    assert.equal(review.checkCount, 0);
    assert.match(textsOf(allNotes(review)), /no Person Information sheet/i);
  },

  'a month with the shared box checked and no hours is called out with its month'() {
    const model = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', null, null, true]], { birth: '1980-01-02', baptism: '2000-05-06' }),
    ]);
    const review = PdfImport.reviewNotes(model);
    assert.match(textsOf(allNotes(review)), /no hours printed \(Oct 2024\)/);
    assert.ok(review.checkCount >= 1);
  },

  'impossible and unusually high hours are flagged differently'() {
    const model = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', 1, 800], ['November', 1, 350], ['December', 1, 70]], { birth: '1980-01-02', baptism: '2000-05-06' }),
    ]);
    const text = textsOf(allNotes(PdfImport.reviewNotes(model)));
    assert.match(text, /Oct 2024: more hours than there are in a month/);
    assert.match(text, /Nov 2024: the hours are unusually high/);
    assert.doesNotMatch(text, /Dec 2024/);
  },

  'a baptized status with no baptism date is flagged'() {
    const model = PdfImport.parseNwsPages([s21Page('Doe, Jane', [['October', 1, 5]], { birth: '1980-01-02' })]);
    assert.match(textsOf(allNotes(PdfImport.reviewNotes(model))), /no baptism date was found/);
  },

  'the same month on two cards with different numbers is reported, same numbers is not'() {
    const same = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', 1, 5]], { pageNumber: 1 }),
      s21Page('Doe, Jane', [['October', 1, 5]], { pageNumber: 2 }),
    ]);
    assert.doesNotMatch(textsOf(same.publishers[0].warnings.map(text => ({ text }))), /more than one S-21/);
    const differ = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', 1, 5]], { pageNumber: 1 }),
      s21Page('Doe, Jane', [['October', 1, 9]], { pageNumber: 2 }),
    ]);
    assert.equal(differ.publishers.length, 1);
    assert.equal(differ.publishers[0].reports.length, 1);
    assert.match(differ.publishers[0].warnings.join('\n'), /Oct 2024 is on more than one S-21 with different numbers \(5 h, 1 study and 9 h, 1 study\)/);
  },

  'two PDFs that disagree about a detail say which detail and which value is used'() {
    const model = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', 1, 5]], { birth: '1980-01-02', pageNumber: 1 }),
      s21Page('Doe, Jane', [['October', 1, 5]], { birth: '1980-01-20', pageNumber: 2 }),
    ]);
    const text = model.publishers[0].warnings.join('\n');
    assert.match(text, /Date of birth is different on the two PDFs: "1980-01-02" and "1980-01-20"/);
    assert.match(text, /"1980-01-02" is being used/);
  },

  'a difference only in capitals or punctuation is not reported'() {
    const model = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', 1, 5]], { pageNumber: 1 }),
      s21Page('DOE, JANE', [['October', 1, 5]], { pageNumber: 2 }),
    ]);
    assert.equal(model.publishers.length, 1);
    assert.equal(model.publishers[0].warnings.length, 0);
  },

  'a file with no text is explained as a scan, not as the wrong sheet'() {
    const model = PdfImport.parseNwsPages([{ fileName: 'scan.pdf', pageNumber: 1, items: [] }]);
    assert.equal(model.publishers.length, 0);
    assert.match(model.warnings.join('\n'), /scan\.pdf has no text that can be read.*scan or a photo/);
  },

  'a file that is some other document is skipped with a plain message'() {
    const model = PdfImport.parseNwsPages([{ fileName: 'menu.pdf', pageNumber: 1, items: [item('Lunch menu', 10, 10)] }]);
    assert.match(model.warnings.join('\n'), /menu\.pdf is not an S-21 or a Person Information sheet, so the whole file was skipped/);
    assert.deepEqual(model.unrecognized, ['menu.pdf']);
  },

  'one unrecognized page in a good file names the page and keeps the rest'() {
    const model = PdfImport.parseNwsPages([
      s21Page('Doe, Jane', [['October', 1, 5]], { fileName: 'mix.pdf', pageNumber: 1 }),
      { fileName: 'mix.pdf', pageNumber: 2, items: [item('Something else', 10, 10)] },
    ]);
    assert.equal(model.publishers.length, 1);
    assert.match(model.warnings.join('\n'), /mix\.pdf: page 2 was not recognized and was skipped. The other pages were used/);
    assert.deepEqual(model.unrecognized, []);
  },

  'empty S-21 forms are skipped with one message, not turned into publishers'() {
    const blank = n => s21Page('', [], { fileName: 'blank.pdf', pageNumber: n });
    const model = PdfImport.parseNwsPages([blank(1), blank(2), blank(3)]);
    assert.equal(model.publishers.length, 0);
    assert.match(model.warnings.join('\n'), /blank\.pdf: 3 empty S-21 pages .* were skipped/);
  },

  'a few nameless cards with data are kept so nothing is lost silently'() {
    const model = PdfImport.parseNwsPages([
      s21Page('', [['October', 1, 5]], { fileName: 'odd.pdf', pageNumber: 1 }),
      s21Page('', [['October', 1, 6]], { fileName: 'odd.pdf', pageNumber: 2 }),
    ]);
    assert.equal(model.publishers.length, 2);
    assert.match(model.publishers[0].warnings.join('\n'), /No publisher name could be read from the S-21 in odd\.pdf/);
  },

  'dozens of nameless cards from one file are skipped with a single explanation'() {
    const pages = [];
    for (let n = 1; n <= 20; n++) pages.push(s21Page('', [['October', 1, n]], { fileName: 'other-layout.pdf', pageNumber: n }));
    const model = PdfImport.parseNwsPages(pages);
    assert.equal(model.publishers.length, 0);
    assert.match(model.warnings.join('\n'), /other-layout\.pdf: 20 pages have no name the tool can read, so they were skipped/);
  },

  'notes are plain text for the page to escape, and grouped by person'() {
    const model = PdfImport.parseNwsPages([s21Page('Doe, Jane', [['October', 1, 800]], { baptism: '2000-05-06' })]);
    const review = PdfImport.reviewNotes(model);
    assert.equal(review.publishers.length, 1);
    assert.equal(review.publishers[0].index, 0);
    assert.equal(review.publishers[0].name, 'Jane Doe');
    for (const entry of allNotes(review)) assert.ok(['check', 'note'].includes(entry.severity));
  },
};
Object.assign(tests, reviewTests);

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`ok   ${name}`); }
  catch (error) { failed++; console.log(`FAIL ${name}\n     ${error.message}`); }
}
process.exit(failed ? 1 : 0);
