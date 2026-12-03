/*
 * The terms gate. The tool pages (/export and /import) send a visitor back to
 * the landing page until they have accepted the Terms of Use in this browser tab.
 *
 * The only thing stored is one flag in sessionStorage. It holds the terms
 * version the visitor accepted, lives only until the tab is closed, and is never
 * sent anywhere (the page makes no network requests at all). No cookies are used.
 * Raise VERSION whenever the terms change in a way people should see again.
 *
 * Pages opt in with:  <html data-terms-gate="required">  and load this file in <head>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TermsGate = api;

  if (typeof document !== 'undefined' && document.documentElement.dataset.termsGate === 'required') {
    api.requireAcceptance(root.sessionStorage, root.location);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const VERSION = '2026-12-03-1';
  const KEY = 'termsAccepted';

  // Where the landing page may send a visitor after they accept. A fixed list,
  // so a crafted ?next= link can never lead anywhere else.
  const TOOLS = {
    '/export': 'Export from Hourglass',
    '/import': 'Import PDFs to Hourglass',
  };

  function safeNext(value) {
    return Object.prototype.hasOwnProperty.call(TOOLS, value) ? value : '';
  }

  function storageWorks(storage) {
    try {
      const probe = '__terms_probe__';
      storage.setItem(probe, '1');
      storage.removeItem(probe);
      return true;
    } catch (error) {
      return false;
    }
  }

  function isAccepted(storage) {
    try {
      return storage.getItem(KEY) === VERSION;
    } catch (error) {
      return false;
    }
  }

  function accept(storage) {
    try {
      storage.setItem(KEY, VERSION);
      return true;
    } catch (error) {
      return false;
    }
  }

  function landingUrl(path) {
    const next = safeNext(path);
    return next ? `/?next=${encodeURIComponent(next)}` : '/';
  }

  // Send the visitor to the landing page unless they have accepted. If the
  // browser blocks session storage, acceptance cannot be remembered, so let the
  // page load instead of trapping the visitor in a redirect loop.
  function requireAcceptance(storage, location) {
    if (!storage || !storageWorks(storage)) return false;
    if (isAccepted(storage)) return false;
    location.replace(landingUrl(location.pathname));
    return true;
  }

  return { VERSION, KEY, TOOLS, safeNext, storageWorks, isAccepted, accept, landingUrl, requireAcceptance };
});
