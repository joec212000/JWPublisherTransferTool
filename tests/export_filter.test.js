// Run with: node tests/export_filter.test.js  (also run by tests/test_export_filter.py)
const assert = require('node:assert/strict');
const { filterExport, validateExportFile, PRIVILEGE_KEYS } = require('../static/export-filter.js');

function fixture() {
  const privileges = {};
  for (const k of PRIVILEGE_KEYS) privileges[k] = [1, 2, 3];
  return {
    congregation: {
      id: 9, number: 12345, name: 'Test Cong', address: '1 Hall Rd', phone: '555-0000',
      locale: { id: 1, code: 'en' }, secretNote: 'internal',
    },
    publishers: [
      {
        id: 1, uuid: 'u1', firstname: 'Ann', lastname: 'One', address_id: 10,
        comments: 'private shepherding note', tags: ['needs-visit'], permissionusergroups: [7],
        emergencycontacts: [{ id: 1, name: 'Contact' }], internalFlag: 'x', status: 'Baptized Publisher',
      },
      { id: 2, uuid: 'u2', firstname: 'Bob', lastname: 'Two', address_id: 11, comments: 'other note' },
      { id: 3, uuid: 'u3', firstname: 'Cy', lastname: 'Three', address_id: 10 },
    ],
    addresses: [{ id: 10, line1: 'A' }, { id: 11, line1: 'B' }, { id: 12, line1: 'C' }],
    fsGroups: [{ id: 1, name: 'Group', members: [1, 2, 3] }],
    attendance: { attendance: [{ id: 1 }], attendanceGroups: [{ id: 1 }] },
    reports: [
      { id: 1, user: { id: 1 }, month: 1 },
      { id: 2, user: { id: 2 }, month: 1 },
      { id: 3, user: { id: 3 }, month: 1 },
    ],
    notPublishers: [{ id: 50, firstname: 'Stranger' }],
    monthlyTotals: [{ id: 1 }],
    privileges,
    territories: [{ id: 1 }],
    territoryRecords: [{ id: 1 }],
  };
}

const tests = {
  'keeps only the selected publisher and their own address and reports'() {
    const out = filterExport(fixture(), new Set([1]));
    assert.deepEqual(out.publishers.map(p => p.id), [1]);
    assert.deepEqual(out.addresses.map(a => a.id), [10]);
    assert.deepEqual(out.reports.map(r => r.id), [1]);
    assert.ok(!JSON.stringify(out).includes('Bob'));
    assert.ok(!JSON.stringify(out).includes('Stranger'));
  },

  'congregation-wide lists are empty'() {
    const out = filterExport(fixture(), new Set([1, 2]));
    assert.deepEqual(out.fsGroups, []);
    assert.deepEqual(out.attendance, { attendance: [], attendanceGroups: [] });
    assert.deepEqual(out.notPublishers, []);
    assert.deepEqual(out.monthlyTotals, []);
    assert.deepEqual(out.territories, []);
    assert.deepEqual(out.territoryRecords, []);
  },

  'privileges list only selected publishers'() {
    const out = filterExport(fixture(), new Set([2]));
    for (const key of PRIVILEGE_KEYS) assert.deepEqual(out.privileges[key], [2]);
  },

  'congregation keeps only identifying fields'() {
    const out = filterExport(fixture(), new Set([1]));
    assert.deepEqual(Object.keys(out.congregation).sort(), ['id', 'locale', 'name', 'number']);
  },

  'comments are left out unless asked for'() {
    assert.equal(filterExport(fixture(), new Set([1])).publishers[0].comments, null);
    assert.equal(filterExport(fixture(), new Set([1]), { includeComments: false }).publishers[0].comments, null);
    assert.equal(
      filterExport(fixture(), new Set([1]), { includeComments: true }).publishers[0].comments,
      'private shepherding note',
    );
  },

  'tags, permission groups and unknown fields are dropped'() {
    const pub = filterExport(fixture(), new Set([1])).publishers[0];
    assert.deepEqual(pub.tags, []);
    assert.deepEqual(pub.permissionusergroups, []);
    assert.equal('internalFlag' in pub, false);
    assert.deepEqual(pub.emergencycontacts, [{ id: 1, name: 'Contact' }]);
  },

  'a valid file passes validation'() {
    validateExportFile(fixture());
  },

  'ids that are not whole numbers are rejected'() {
    for (const bad of ['1);alert(1)//', 1.5, -1, null, undefined, {}, [1]]) {
      const data = fixture();
      data.publishers[0].id = bad;
      assert.throws(() => validateExportFile(data), /whole-number id/, `accepted ${JSON.stringify(bad)}`);
    }
  },

  'duplicate ids are rejected'() {
    const data = fixture();
    data.publishers[1].id = 1;
    assert.throws(() => validateExportFile(data), /share the same id/);
  },

  'a report with a hostile publisher id is rejected'() {
    const data = fixture();
    data.reports[0].user.id = '1);alert(1)//';
    assert.throws(() => validateExportFile(data), /invalid publisher id/);
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
