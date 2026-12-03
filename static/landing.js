// Landing page: the visitor must tick the box before either tool opens.
// Uses TermsGate (static/terms-gate.js). Nothing here touches uploaded files.

const agree = document.getElementById('terms-agree');
const toolButtons = [...document.querySelectorAll('[data-click="enterTool"]')];
const nextNote = document.getElementById('next-note');
const storageNote = document.getElementById('storage-note');

function syncButtons() {
  for (const button of toolButtons) button.disabled = !agree.checked;
}

agree.addEventListener('change', syncButtons);

// A visitor who already accepted in this tab does not have to do it again.
if (TermsGate.isAccepted(window.sessionStorage)) agree.checked = true;
syncButtons();

if (!TermsGate.storageWorks(window.sessionStorage)) {
  storageNote.classList.remove('hidden');
}

// Sent here by a tool page: say which tool they were going to.
const requested = TermsGate.safeNext(new URLSearchParams(window.location.search).get('next') || '');
if (requested) {
  nextNote.textContent = `Accept the terms below to open: ${TermsGate.TOOLS[requested]}.`;
  nextNote.classList.remove('hidden');
}

UI.on('click', 'enterTool', el => {
  if (!agree.checked) return;
  const target = TermsGate.safeNext(el.dataset.href || '');
  if (!target) return;
  TermsGate.accept(window.sessionStorage);
  window.location.href = target;
});
