// Run with: node tests/terms_gate.test.js  (also run by tests/test_legal_pages.py)
const assert = require('node:assert/strict');
const TermsGate = require('../static/terms-gate.js');

const memoryStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    getItem: key => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: key => { delete data[key]; },
    data,
  };
};
const blockedStorage = () => ({
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); },
  removeItem() { throw new Error('blocked'); },
});
const fakeLocation = pathname => ({ pathname, replaced: null, replace(url) { this.replaced = url; } });

const tests = {
  'only the two tool pages are valid redirect targets'() {
    assert.equal(TermsGate.safeNext('/export'), '/export');
    assert.equal(TermsGate.safeNext('/import'), '/import');
    for (const bad of ['', '/', '/help', '//evil.example', 'https://evil.example', '/export/', '/export?x=1', 'javascript:alert(1)', '/__proto__', 'constructor', 'toString']) {
      assert.equal(TermsGate.safeNext(bad), '', `rejected: ${bad}`);
    }
  },

  'the landing URL carries the page the visitor wanted, and only if it is a tool page'() {
    assert.equal(TermsGate.landingUrl('/import'), '/?next=%2Fimport');
    assert.equal(TermsGate.landingUrl('/export'), '/?next=%2Fexport');
    assert.equal(TermsGate.landingUrl('/export.html'), '/');
    assert.equal(TermsGate.landingUrl('//evil.example'), '/');
  },

  'accepting stores the current version and is remembered'() {
    const storage = memoryStorage();
    assert.equal(TermsGate.isAccepted(storage), false);
    assert.equal(TermsGate.accept(storage), true);
    assert.equal(TermsGate.isAccepted(storage), true);
    assert.equal(storage.data[TermsGate.KEY], TermsGate.VERSION);
  },

  'an older accepted version does not count, so changed terms are shown again'() {
    const storage = memoryStorage({ [TermsGate.KEY]: '2000-01-01-0' });
    assert.equal(TermsGate.isAccepted(storage), false);
  },

  'a visitor who has not accepted is sent to the landing page'() {
    const location = fakeLocation('/import');
    assert.equal(TermsGate.requireAcceptance(memoryStorage(), location), true);
    assert.equal(location.replaced, '/?next=%2Fimport');
  },

  'a visitor who has accepted stays where they are'() {
    const storage = memoryStorage();
    TermsGate.accept(storage);
    const location = fakeLocation('/export');
    assert.equal(TermsGate.requireAcceptance(storage, location), false);
    assert.equal(location.replaced, null);
  },

  'blocked session storage never traps a visitor in a redirect loop'() {
    const location = fakeLocation('/export');
    assert.equal(TermsGate.requireAcceptance(blockedStorage(), location), false);
    assert.equal(location.replaced, null);
    assert.equal(TermsGate.requireAcceptance(undefined, location), false);
    assert.equal(TermsGate.accept(blockedStorage()), false);
    assert.equal(TermsGate.isAccepted(blockedStorage()), false);
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`ok   ${name}`); }
  catch (error) { failed++; console.log(`FAIL ${name}\n     ${error.message}`); }
}
process.exit(failed ? 1 : 0);
