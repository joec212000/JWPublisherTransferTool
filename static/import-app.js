// pdf.js loads as a module (static/pdfjs-loader.js) after this file runs.
const pdfjsReady = new Promise(resolve => {
  if (window.pdfjsLib) resolve(window.pdfjsLib);
  else window.addEventListener('pdfjs-ready', () => resolve(window.pdfjsLib), { once: true });
});

const STATUS_OPTIONS = [
  'Regular Pioneer', 'Special Pioneer', 'Continuous Auxiliary Pioneer',
  'Auxiliary Pioneer', 'Baptized Publisher', 'Unbaptized Publisher',
];
const PIONEER_OPTIONS = [
  ['', 'Publisher'],
  ['Regular', 'Regular pioneer'],
  ['Auxiliary', 'Auxiliary pioneer'],
];

let queuedFiles = [];
let model = null;

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  addFiles(e.dataTransfer.files);
});
fileInput.addEventListener('change', () => {
  addFiles(fileInput.files);
  fileInput.value = '';
});

function addFiles(fileList) {
  const err = document.getElementById('upload-error');
  err.classList.add('hidden');
  const { accepted, problems } = Limits.checkPdfQueue(queuedFiles, [...fileList]);
  queuedFiles.push(...accepted);
  if (problems.length) {
    err.innerHTML = problems.map(problem => `<p>${escapeHtml(problem)}</p>`).join('');
    err.classList.remove('hidden');
  }
  renderFileList();
}

function renderFileList() {
  const list = document.getElementById('file-list');
  list.innerHTML = queuedFiles.map((file, index) =>
    `<li class="flex items-center justify-between gap-3 bg-gray-50 rounded-lg px-3 py-2">
      <span class="truncate">${escapeHtml(file.name)} <span class="text-gray-400">&middot; ${escapeHtml(Limits.formatBytes(file.size))}</span></span>
      <button type="button" class="text-gray-400 hover:text-red-600 text-xs" data-click="removeFile" data-index="${index}">Remove</button>
    </li>`
  ).join('');
  document.getElementById('btn-review').disabled = queuedFiles.length === 0;
}

function removeFile(index) {
  queuedFiles.splice(index, 1);
  renderFileList();
}

async function reviewFiles() {
  const err = document.getElementById('upload-error');
  err.classList.add('hidden');
  const button = document.getElementById('btn-review');
  button.disabled = true;
  button.textContent = 'Reading PDFs…';
  try {
    const pages = [];
    const failed = [];
    for (const file of queuedFiles) {
      try {
        pages.push(...await extractPages(file, Limits.LIMITS.pdfMaxPagesTotal - pages.length));
      } catch (error) {
        failed.push(`${file.name} was skipped because ${Limits.explainPdfError(error)}`);
      }
    }
    model = PdfImport.parseNwsPages(pages);
    model.congregationNumber = '';
    model.warnings = failed.concat(model.warnings);
    if (!model.publishers.length) {
      const reasons = model.warnings.map(escapeHtml).map(text => `<p>${text}</p>`).join('');
      const error = new Error('No S-21 or Person Information sheet was found in those PDFs.');
      error.detailHtml = reasons;
      throw error;
    }
    renderReview();
    document.getElementById('step-upload').classList.add('hidden');
    document.getElementById('step-review').classList.remove('hidden');
    window.scrollTo(0, 0);
  } catch (error) {
    err.innerHTML = `<p>${escapeHtml(error.message || 'Could not read those PDFs.')}</p>${error.detailHtml || ''}`;
    err.classList.remove('hidden');
  } finally {
    button.disabled = queuedFiles.length === 0;
    button.textContent = 'Review import →';
  }
}

function makeError(name, message) {
  const error = new Error(message);
  error.name = name;
  return error;
}

async function extractPages(file, pagesLeft) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (!Limits.looksLikePdf(data)) throw makeError('InvalidPDFException', 'not a PDF');
  const pdfjs = await pdfjsReady;
  const deadline = Date.now() + Limits.LIMITS.pdfReadTimeoutMs;
  // Text only: no scripting, no WebAssembly image decoders, no font loading.
  const task = pdfjs.getDocument({
    data,
    disableFontFace: true,
    isEvalSupported: false,
    useWasm: false,
    enableScripting: false,
  });
  const pages = [];
  try {
    const doc = await task.promise;
    const perFile = Limits.LIMITS.pdfMaxPagesPerFile;
    if (doc.numPages > perFile) {
      throw makeError('TooManyPages', `it has ${doc.numPages} pages, more than the ${perFile} this tool reads from one file.`);
    }
    if (doc.numPages > pagesLeft) {
      throw makeError('TooManyPages', `the PDFs together have too many pages (the limit is ${Limits.LIMITS.pdfMaxPagesTotal}). Do this one in a second batch.`);
    }
    for (let number = 1; number <= doc.numPages; number++) {
      if (Date.now() > deadline) {
        throw makeError('ReadTimeout', `it took longer than ${Limits.LIMITS.pdfReadTimeoutMs / 1000} seconds to read.`);
      }
      const page = await doc.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = [];
      for (const item of content.items) {
        if (!item.str || !item.str.trim()) continue;
        items.push({
          text: item.str.trim(),
          x: item.transform[4],
          y: viewport.height - item.transform[5],
          width: item.width,
        });
      }
      pages.push({ fileName: file.name, pageNumber: number, items });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return pages;
}

function backToFiles() {
  document.getElementById('step-review').classList.add('hidden');
  document.getElementById('step-upload').classList.remove('hidden');
  model = null;
}

function renderReview() {
  const pubs = model.publishers;
  const reportCount = pubs.reduce((sum, pub) => sum + pub.reports.filter(report => report.include).length, 0);
  document.getElementById('review-summary').textContent =
    `${pubs.length} publisher${pubs.length === 1 ? '' : 's'} · ${reportCount} field service report${reportCount === 1 ? '' : 's'}. ` +
    'An S-21 and a person sheet with the same name were merged. Check the months before you download.';

  const review = PdfImport.reviewNotes(model);
  renderReviewNotes(review);
  const notesByPublisher = new Map(review.publishers.map(entry => [entry.index, entry.notes]));

  document.getElementById('publisher-cards').innerHTML = pubs.map((pub, index) => publisherCard(pub, index, notesByPublisher.get(index))).join('');
}

function noteItem(note) {
  const mark = note.severity === 'check'
    ? '<span class="font-semibold text-amber-800">Check:</span>'
    : '<span class="font-semibold text-gray-500">Note:</span>';
  return `<li>${mark} ${escapeHtml(note.text)}</li>`;
}

function renderReviewNotes(review) {
  const box = document.getElementById('warning-box');
  if (!review.general.length && !review.publishers.length) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const heading = review.checkCount
    ? `Check ${review.checkCount === 1 ? 'this' : 'these'} before you download`
    : 'A few things to know before you download';
  const counts = [
    review.checkCount ? `${review.checkCount} to check` : '',
    review.noteCount ? `${review.noteCount} for your information` : '',
  ].filter(Boolean).join(' · ');
  const general = review.general.length
    ? `<div><p class="font-medium text-amber-900 mb-1">About the files</p>
        <ul class="list-disc pl-5 space-y-1">${review.general.map(noteItem).join('')}</ul></div>`
    : '';
  const people = review.publishers.map(entry => `
    <div>
      <p class="font-medium text-amber-900 mb-1"><a href="#pub-${entry.index}" class="underline hover:no-underline">${escapeHtml(entry.name)}</a></p>
      <ul class="list-disc pl-5 space-y-1">${entry.notes.map(noteItem).join('')}</ul>
    </div>`).join('');
  box.classList.remove('hidden');
  box.innerHTML = `
    <p class="text-base font-semibold text-amber-900">${escapeHtml(heading)}</p>
    <p class="text-xs text-amber-800 mb-3">${escapeHtml(counts)}. None of these stop the download. Fix what you can in the forms below.</p>
    <div class="space-y-3">${general}${people}</div>`;
}

function publisherCard(pub, index, notes) {
  const checks = (notes || []).filter(note => note.severity === 'check').length;
  const badge = checks
    ? `<span class="text-xs font-medium text-amber-800 bg-amber-100 rounded-full px-2 py-0.5">${checks} to check</span>`
    : '';
  const included = pub.reports.filter(report => report.include).length;
  const sources = (pub.sources || []).join(' · ');
  return `
    <article id="pub-${index}" class="bg-white rounded-xl shadow-sm border ${checks ? 'border-amber-300' : 'border-gray-200'} p-6">
      <div class="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h3 class="text-base font-semibold text-gray-900">${escapeHtml(pub.lastname)}, ${escapeHtml(pub.firstname)} ${badge}</h3>
        <span class="text-xs text-gray-400">${included} report${included === 1 ? '' : 's'}${sources ? ' · ' + escapeHtml(sources) : ''}</span>
      </div>
      <div class="grid sm:grid-cols-3 gap-3">
        ${field(index, 'firstname', 'First name')}
        ${field(index, 'middlename', 'Middle name')}
        ${field(index, 'lastname', 'Last name')}
        ${selectField(index, 'sex', 'Sex', [['', ''], ['Female', 'Female'], ['Male', 'Male']], pub.sex)}
        ${field(index, 'birth', 'Date of birth', 'date')}
        ${field(index, 'baptism', 'Date of baptism', 'date')}
        ${selectField(index, 'status', 'Status', STATUS_OPTIONS.map(option => [option, option]), pub.status)}
        ${selectField(index, 'appt', 'Appointment', [['', 'None'], ['Elder', 'Elder'], ['MS', 'Ministerial servant']], pub.appt)}
        <label class="flex items-end gap-2 pb-2 text-sm text-gray-700">
          <input type="checkbox" data-pub="${index}" data-field="anointed" ${pub.anointed ? 'checked' : ''}
            class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
          Anointed
        </label>
        ${field(index, 'cellphone', 'Mobile phone')}
        ${field(index, 'homephone', 'Home phone')}
        ${field(index, 'email', 'Email', 'email')}
        ${field(index, 'address1', 'Address', 'text', 'sm:col-span-2')}
        ${field(index, 'city', 'City')}
        ${field(index, 'state', 'State')}
        ${field(index, 'postalcode', 'Postal code')}
      </div>
      <label class="block text-xs font-medium text-gray-600 mt-3 mb-1">Comments imported with the publisher</label>
      <textarea data-pub="${index}" data-field="comments" rows="3"
        class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none">${escapeHtml(pub.comments || '')}</textarea>
      ${assignmentsBlock(pub, index)}
      ${familyBlock(pub, index)}
      ${contactsBlock(pub, index)}
      ${reportsBlock(pub, index)}
    </article>`;
}

function field(index, name, label, type, span) {
  const pub = model.publishers[index];
  return `
    <div class="${span || ''}">
      <label class="block text-xs font-medium text-gray-600 mb-1">${label}</label>
      <input type="${type || 'text'}" data-pub="${index}" data-field="${name}" value="${escapeHtml(pub[name] || '')}"
        class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none" />
    </div>`;
}

function selectField(index, name, label, options, current) {
  const html = options.map(([value, text]) =>
    `<option value="${escapeHtml(value)}" ${value === (current || '') ? 'selected' : ''}>${escapeHtml(text)}</option>`
  ).join('');
  return `
    <div>
      <label class="block text-xs font-medium text-gray-600 mb-1">${label}</label>
      <select data-pub="${index}" data-field="${name}"
        class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none bg-white">${html}</select>
    </div>`;
}

function assignmentsBlock(pub, index) {
  if (!pub.assignments || !pub.assignments.length) return '';
  return `
    <div class="mt-4 p-3 bg-gray-50 rounded-lg">
      <p class="text-xs font-medium text-gray-600 mb-1">Meeting parts printed on the person sheet</p>
      <ul class="text-sm text-gray-600 space-y-0.5">
        ${pub.assignments.map(line => `<li>${escapeHtml(line)}</li>`).join('')}
      </ul>
      <p class="text-xs text-gray-400 mt-2">These are not turned into Hourglass privileges. Copy anything you want to keep into the comments box.</p>
    </div>`;
}

function familyBlock(pub, index) {
  if (!pub.familyMembers || !pub.familyMembers.length) return '';
  const rows = pub.familyMembers.map((member, memberIndex) => `
    <div class="border border-gray-200 rounded-lg p-3">
      <label class="flex items-center gap-2 text-sm font-medium text-gray-800 mb-2">
        <input type="checkbox" data-pub="${index}" data-member="${memberIndex}" data-mfield="include" ${member.include ? 'checked' : ''}
          class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
        Include ${escapeHtml([member.firstname, member.lastname, member.suffix].filter(Boolean).join(' '))} as a separate publisher
      </label>
      <div class="grid sm:grid-cols-4 gap-2">
        ${mini(index, memberIndex, 'firstname', 'First', member.firstname)}
        ${mini(index, memberIndex, 'lastname', 'Last', member.lastname)}
        ${mini(index, memberIndex, 'birth', 'Birth', member.birth, 'date')}
        ${mini(index, memberIndex, 'cellphone', 'Mobile', member.cellphone)}
      </div>
    </div>`).join('');
  return `
    <div class="mt-4">
      <p class="text-xs font-medium text-gray-600 mb-2">Believing family members on the person sheet</p>
      <div class="space-y-2">${rows}</div>
      <p class="text-xs text-gray-400 mt-2">Left unchecked, they stay off the import. If you include someone, they share this address and are not given field service reports.</p>
    </div>`;
}

function mini(index, memberIndex, fieldName, label, value, type) {
  return `
    <div>
      <label class="block text-xs text-gray-500 mb-1">${label}</label>
      <input type="${type || 'text'}" data-pub="${index}" data-member="${memberIndex}" data-mfield="${fieldName}" value="${escapeHtml(value || '')}"
        class="w-full px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none" />
    </div>`;
}

function contactsBlock(pub, index) {
  if (!pub.emergencyContacts || !pub.emergencyContacts.length) return '';
  const rows = pub.emergencyContacts.map((contact, contactIndex) => `
    <div class="grid sm:grid-cols-4 gap-2">
      ${contactInput(index, contactIndex, 'name', 'Name', contact.name)}
      ${contactInput(index, contactIndex, 'cellphone', 'Mobile', contact.cellphone)}
      ${contactInput(index, contactIndex, 'homephone', 'Home', contact.homephone)}
      ${contactInput(index, contactIndex, 'email', 'Email', contact.email)}
    </div>`).join('');
  return `
    <div class="mt-4">
      <p class="text-xs font-medium text-gray-600 mb-2">Emergency contacts</p>
      <div class="space-y-2">${rows}</div>
    </div>`;
}

function contactInput(index, contactIndex, fieldName, label, value) {
  return `
    <div>
      <label class="block text-xs text-gray-500 mb-1">${label}</label>
      <input type="text" data-pub="${index}" data-contact="${contactIndex}" data-cfield="${fieldName}" value="${escapeHtml(value || '')}"
        class="w-full px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none" />
    </div>`;
}

function reportsBlock(pub, index) {
  if (!pub.reports.length) {
    return '<p class="mt-4 text-sm text-gray-400">No S-21 months were found for this publisher. The person record will still be included.</p>';
  }
  const rows = pub.reports.map((report, reportIndex) => {
    const pioneer = PIONEER_OPTIONS.map(([value, text]) =>
      `<option value="${value}" ${value === (report.pioneer || '') ? 'selected' : ''}>${text}</option>`
    ).join('');
    return `
      <tr class="${report.hoursBlank ? 'bg-amber-50' : ''}">
        <td class="px-2 py-1.5 text-center">
          <input type="checkbox" data-pub="${index}" data-report="${reportIndex}" data-rfield="include" ${report.include ? 'checked' : ''}
            class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
        </td>
        <td class="px-2 py-1.5 whitespace-nowrap text-gray-800">${escapeHtml(PdfImport.monthLabel(report))}</td>
        <td class="px-2 py-1.5">
          <input type="number" min="0" step="0.01" data-pub="${index}" data-report="${reportIndex}" data-rfield="hours"
            value="${report.hours == null ? '' : escapeHtml(report.hours)}" placeholder="0"
            class="w-20 px-2 py-1 border border-gray-300 rounded text-sm" />
        </td>
        <td class="px-2 py-1.5">
          <input type="number" min="0" step="1" data-pub="${index}" data-report="${reportIndex}" data-rfield="studies"
            value="${report.studies == null ? '' : escapeHtml(report.studies)}"
            class="w-16 px-2 py-1 border border-gray-300 rounded text-sm" />
        </td>
        <td class="px-2 py-1.5">
          <select data-pub="${index}" data-report="${reportIndex}" data-rfield="pioneer"
            class="px-2 py-1 border border-gray-300 rounded text-sm bg-white">${pioneer}</select>
        </td>
        <td class="px-2 py-1.5 text-xs text-amber-800">${report.note ? escapeHtml(report.note) : ''}</td>
      </tr>`;
  }).join('');
  return `
    <div class="mt-4">
      <p class="text-xs font-medium text-gray-600 mb-2">Field service reports from the S-21</p>
      <p class="text-xs text-gray-400 mb-2">A service year runs September through August. September of service year 2025 is September 2024. Months with an empty grid are omitted. Highlighted rows had the shared box checked and no hours printed.</p>
      <div class="overflow-x-auto border border-gray-200 rounded-lg">
        <table class="w-full text-sm">
          <thead class="bg-gray-50 text-left text-xs text-gray-500">
            <tr>
              <th class="px-2 py-2 font-medium">Use</th>
              <th class="px-2 py-2 font-medium">Month</th>
              <th class="px-2 py-2 font-medium">Hours</th>
              <th class="px-2 py-2 font-medium">Studies</th>
              <th class="px-2 py-2 font-medium">Pioneer</th>
              <th class="px-2 py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100">${rows}</tbody>
        </table>
      </div>
    </div>`;
}

document.getElementById('step-review').addEventListener('input', event => {
  if (!model) return;
  const el = event.target;
  const pub = model.publishers[el.dataset.pub];
  if (!pub) return;
  if (el.dataset.member != null && el.dataset.mfield) {
    const member = pub.familyMembers[el.dataset.member];
    member[el.dataset.mfield] = el.type === 'checkbox' ? el.checked : el.value;
    return;
  }
  if (el.dataset.contact != null && el.dataset.cfield) {
    pub.emergencyContacts[el.dataset.contact][el.dataset.cfield] = el.value;
    return;
  }
  if (el.dataset.report != null && el.dataset.rfield) {
    const report = pub.reports[el.dataset.report];
    if (el.dataset.rfield === 'include') report.include = el.checked;
    else if (el.dataset.rfield === 'hours') {
      report.hours = el.value === '' ? null : Number(el.value);
      if (el.value !== '') {
        report.hoursBlank = false;
        report.note = '';
        const row = el.closest('tr');
        if (row) {
          row.classList.remove('bg-amber-50');
          const note = row.lastElementChild;
          if (note) note.textContent = '';
        }
      }
    } else if (el.dataset.rfield === 'studies') {
      report.studies = el.value === '' ? null : Number(el.value);
    } else {
      report.pioneer = el.value;
    }
    return;
  }
  if (el.dataset.field) {
    pub[el.dataset.field] = el.type === 'checkbox' ? el.checked : el.value;
  }
});

function downloadHourglass() {
  const data = PdfImport.buildHourglassJson(model);
  const stamp = new Date().toISOString().slice(0, 10);
  const pubs = data.publishers || [];
  let stem = 'Transfer';
  if (pubs.length === 1) {
    const last = filePart(pubs[0].lastname);
    const first = filePart(pubs[0].firstname);
    stem = ['Transfer', last, first].filter(Boolean).join('_');
  } else if (pubs.length > 1) {
    stem = `Transfer_${pubs.length}_publishers`;
  }
  downloadTextFile(`${stem}_${stamp}.json`, JSON.stringify(data, null, 2));
}

function filePart(value) {
  return String(value || '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
}

function downloadTextFile(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// --- Event handlers (replace inline onclick attributes) ---

UI.on('click', 'reviewFiles', () => reviewFiles());
UI.on('click', 'backToFiles', () => backToFiles());
UI.on('click', 'downloadHourglass', () => downloadHourglass());
UI.on('click', 'removeFile', el => removeFile(Number(el.dataset.index)));
