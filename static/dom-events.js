/*
 * Delegated event handling, used instead of inline onclick/oninput/onchange
 * attributes. Markup names a handler (data-click="toggleSelect") and passes
 * data as plain data-* attributes. Handlers are looked up by name in a fixed
 * table, and nothing taken from an uploaded file is ever run as code.
 *
 * Usage:
 *   UI.on('click', 'toggleSelect', (el, event) => { ... el.dataset.id ... });
 *   <tr data-click="toggleSelect" data-id="12">
 */
const UI = (() => {
  const handlers = { click: {}, input: {}, change: {} };

  function on(type, name, fn) {
    handlers[type][name] = fn;
  }

  for (const type of Object.keys(handlers)) {
    document.addEventListener(type, event => {
      if (!(event.target instanceof Element)) return;
      const el = event.target.closest(`[data-${type}]`);
      if (!el) return;
      const fn = handlers[type][el.getAttribute(`data-${type}`)];
      if (fn) fn(el, event);
    });
  }

  return { on };
})();
