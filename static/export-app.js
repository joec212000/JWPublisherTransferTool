let hourglassData = null;
let publishers = [];
let reportCounts = {};
let selectedIds = new Set();
let currentSort = { key: 'name', asc: true };

// --- File Upload ---

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
});
fileInput.addEventListener('change', () => {
  if (fileInput.files.length) handleFiles(fileInput.files);
  fileInput.value = '';
});

function showUploadError(message) {
  const errBox = document.getElementById('upload-error');
  errBox.textContent = message;
  errBox.classList.remove('hidden');
}

function handleFiles(files) {
  const errBox = document.getElementById('upload-error');
  errBox.classList.add('hidden');
  if (files.length > 1) {
    showUploadError('Please add one file at a time. The Hourglass export is a single .json file.');
    return;
  }
  handleFile(files[0]);
}

function handleFile(file) {
  const problem = Limits.checkJsonFile(file);
  if (problem) {
    showUploadError(problem);
    return;
  }

  const reader = new FileReader();
  reader.onerror = () => showUploadError('The file could not be read. Try choosing it again.');
  reader.onload = e => {
    try {
      const text = e.target.result;
      const notJson = Limits.checkJsonText(text);
      if (notJson) throw new Error(notJson);
      let data;
      try {
        data = JSON.parse(text);
      } catch (parseError) {
        throw new Error('The file is not valid JSON. It may be cut off or edited. Export it from Hourglass again.');
      }
      if (!data.congregation || !Array.isArray(data.publishers)) {
        throw new Error('Missing required fields: congregation and publishers.');
      }
      const tooMany = Limits.checkJsonShape(data);
      if (tooMany) throw new Error(tooMany);
      ExportFilter.validateExportFile(data);
      hourglassData = data;
      loadPublishers(data);
      goToStep(2);
    } catch (err) {
      showUploadError('Invalid Hourglass export: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// --- Publisher Loading ---

function displayName(p) {
  const last = p.lastname || '';
  const first = p.firstname || '';
  const base = last && first ? `${last}, ${first}` : (last || first || '(no name)');
  return `${base}${p.middlename ? ' ' + p.middlename : ''}${p.suffix ? ' ' + p.suffix : ''}`;
}

function loadPublishers(data) {
  publishers = data.publishers.map(p => ({
    id: p.id,
    firstname: p.firstname || '',
    lastname: p.lastname || '',
    status: p.status || 'Unknown',
    appt: p.appt || '—',
    fullName: displayName(p)
  }));

  reportCounts = {};
  (data.reports || []).forEach(r => {
    const uid = r.user?.id;
    if (uid) reportCounts[uid] = (reportCounts[uid] || 0) + 1;
  });

  const statuses = [...new Set(publishers.map(p => p.status))].sort();
  const sel = document.getElementById('filter-status');
  sel.innerHTML = '<option value="">All statuses</option>';
  statuses.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    sel.appendChild(opt);
  });

  const congInfo = document.getElementById('cong-info');
  const c = data.congregation;
  congInfo.innerHTML = `<strong>${escapeHtml(c.name)}</strong> &middot; #${escapeHtml(c.number)} &middot; ${publishers.length} publishers &middot; ${(data.reports || []).length} reports`;

  sortPublishers();
  renderPublishers();
}

// --- Sorting ---

function sortBy(key) {
  if (currentSort.key === key) {
    currentSort.asc = !currentSort.asc;
  } else {
    currentSort = { key, asc: true };
  }
  document.querySelectorAll('[id^="sort-"]').forEach(el => el.textContent = '');
  const arrow = currentSort.asc ? '\u25B2' : '\u25BC';
  const sortEl = document.getElementById('sort-' + key);
  if (sortEl) sortEl.textContent = arrow;

  sortPublishers();
  renderPublishers();
}

function sortPublishers() {
  const k = currentSort.key;
  const dir = currentSort.asc ? 1 : -1;
  publishers.sort((a, b) => {
    let va, vb;
    if (k === 'name') { va = a.fullName.toLowerCase(); vb = b.fullName.toLowerCase(); }
    else if (k === 'status') { va = a.status.toLowerCase(); vb = b.status.toLowerCase(); }
    else if (k === 'appt') { va = a.appt.toLowerCase(); vb = b.appt.toLowerCase(); }
    else { va = ''; vb = ''; }
    return va < vb ? -dir : va > vb ? dir : 0;
  });
}

// --- Filtering & Rendering ---

function getVisiblePublishers() {
  const q = document.getElementById('search-input').value.toLowerCase().trim();
  const statusFilter = document.getElementById('filter-status').value;
  return publishers.filter(p => {
    if (q) {
      const haystack = `${p.firstname} ${p.lastname} ${p.fullName}`.toLowerCase();
      const match = q.split(/\s+/).every(term => haystack.includes(term));
      if (!match) return false;
    }
    if (statusFilter && p.status !== statusFilter) return false;
    return true;
  });
}

function renderPublishers() {
  const tbody = document.getElementById('publisher-list');
  const visible = getVisiblePublishers();

  tbody.innerHTML = visible.map(p => `
    <tr class="publisher-row ${selectedIds.has(p.id) ? 'selected' : ''}" data-click="toggleSelect" data-id="${escapeHtml(p.id)}">
      <td class="px-4 py-3">
        <input type="checkbox" ${selectedIds.has(p.id) ? 'checked' : ''}
          class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" data-publisher-id="${escapeHtml(p.id)}" />
      </td>
      <td class="px-4 py-3 font-medium text-gray-900">${escapeHtml(p.fullName)}</td>
      <td class="px-4 py-3">
        <span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium ${statusColor(p.status)}">
          ${escapeHtml(p.status)}
        </span>
      </td>
      <td class="px-4 py-3 text-gray-600">${escapeHtml(p.appt)}</td>
      <td class="px-4 py-3 text-gray-500">${reportCounts[p.id] || 0}</td>
    </tr>
  `).join('');

  updateSelectionUI();
}

function statusColor(status) {
  if (status.includes('Regular Pioneer')) return 'bg-purple-100 text-purple-700';
  if (status.includes('Auxiliary Pioneer')) return 'bg-blue-100 text-blue-700';
  if (status.includes('Baptized')) return 'bg-green-100 text-green-700';
  if (status.includes('Unbaptized')) return 'bg-yellow-100 text-yellow-700';
  return 'bg-gray-100 text-gray-600';
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// --- Selection ---

function toggleSelect(id) {
  if (selectedIds.has(id)) selectedIds.delete(id);
  else selectedIds.add(id);
  renderPublishers();
}

document.getElementById('select-all').addEventListener('change', function () {
  const visible = getVisiblePublishers();
  if (this.checked) {
    visible.forEach(p => selectedIds.add(p.id));
  } else {
    visible.forEach(p => selectedIds.delete(p.id));
  }
  renderPublishers();
});

function updateSelectionUI() {
  const count = selectedIds.size;
  document.getElementById('selection-count').textContent = `${count} selected`;
  document.getElementById('btn-export').disabled = count === 0;

  const visible = getVisiblePublishers();
  const allChecked = visible.length > 0 && visible.every(p => selectedIds.has(p.id));
  document.getElementById('select-all').checked = allChecked;
}

document.getElementById('search-input').addEventListener('input', renderPublishers);
document.getElementById('filter-status').addEventListener('change', renderPublishers);

// --- Step Navigation ---

function goToStep(step) {
  document.getElementById('step-upload').classList.toggle('hidden', step !== 1);
  document.getElementById('step-select').classList.toggle('hidden', step !== 2);
  document.getElementById('step-export').classList.toggle('hidden', step !== 3);

  for (let i = 1; i <= 3; i++) {
    const ind = document.getElementById('step-ind-' + i);
    ind.classList.remove('active', 'completed');
    if (i < step) ind.classList.add('completed');
    else if (i === step) ind.classList.add('active');
    if (i > step) {
      ind.classList.add('border-gray-300', 'text-gray-400');
      ind.classList.remove('border-brand-600');
    } else {
      ind.classList.remove('border-gray-300', 'text-gray-400');
    }
  }

  if (step === 3) prepareExport();
}

// --- Export (fully client-side -- no data leaves the browser) ---

function buildFilename(pubs) {
  const today = new Date().toISOString().slice(0, 10);
  if (pubs.length === 1) {
    const last = (pubs[0].lastname || 'Unknown').replace(/\s+/g, '_');
    const first = (pubs[0].firstname || '').replace(/\s+/g, '_');
    return `Transfer_${last}_${first}_${today}.json`;
  }
  return `Transfer_${pubs.length}_Publishers_${today}.json`;
}

function prepareExport() {
  const selected = publishers.filter(p => selectedIds.has(p.id));
  const reportCount = selected.reduce((sum, p) => sum + (reportCounts[p.id] || 0), 0);

  document.getElementById('export-summary').textContent =
    `${selected.length} publisher${selected.length !== 1 ? 's' : ''} with ${reportCount} field service report${reportCount !== 1 ? 's' : ''} ready to export.`;

  const details = document.getElementById('export-details');
  details.innerHTML = selected.map(p =>
    `<div class="flex justify-between">
       <span class="text-gray-700">${escapeHtml(p.fullName)}</span>
       <span class="text-gray-400">${reportCounts[p.id] || 0} reports</span>
     </div>`
  ).join('');

  const withComments = selected.filter(p => {
    const full = getFullPublisher(p.id);
    return full && typeof full.comments === 'string' && full.comments.trim();
  }).length;
  document.getElementById('opt-comments').checked = false;
  document.getElementById('comments-note').textContent = withComments
    ? `${withComments} of the ${selected.length} selected publisher${selected.length !== 1 ? 's have' : ' has'} a comment.`
    : 'None of the selected publishers has a comment.';

  prepareLetterSection(selected);
}

function downloadExport() {
  const includeComments = document.getElementById('opt-comments').checked;
  const filtered = ExportFilter.filterExport(hourglassData, selectedIds, { includeComments });
  const filename = buildFilename(filtered.publishers);
  const json = JSON.stringify(filtered, null, 2);

  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- Letters of Introduction (fully client-side PDF generation) ---

let loiState = {};
let loiSelected = [];      // publishers currently shown in the letter section
let loiLetterText = {};    // group key -> current (possibly hand-edited) letter text

function cleanCongName(name) {
  // "Chillum - MD (USA)" -> "Chillum"
  return (name || '').replace(/\s*-\s*[A-Z]{2}\s*\(.*\)\s*$/, '').trim();
}

function formatDateUS(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${m}/${d}/${y}`;
}

function todayLong() {
  return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function getFullPublisher(id) {
  return hourglassData.publishers.find(p => p.id === id);
}

function getPublisherAddress(pub) {
  if (!pub.address_id || !Array.isArray(hourglassData.addresses)) return null;
  return hourglassData.addresses.find(a => a.id === pub.address_id) || null;
}

function buildContactLines(pub) {
  const lines = [];
  if (pub.email) lines.push(pub.email);
  if (pub.cellphone) lines.push(pub.cellphone);
  if (pub.homephone) lines.push(pub.homephone);
  const addr = getPublisherAddress(pub);
  if (addr) {
    if (addr.line1) lines.push(addr.line1);
    if (addr.line2) lines.push(addr.line2);
    const cityLine = [addr.city, addr.state, addr.postalcode].filter(Boolean).join(', ');
    if (cityLine) lines.push(cityLine);
  }
  return lines;
}

const PIONEER_PHRASE = {
  'Regular Pioneer': 'a Regular Pioneer',
  'Special Pioneer': 'a Special Pioneer',
  'Continuous Auxiliary Pioneer': 'a Continuous Auxiliary Pioneer',
  'Auxiliary Pioneer': 'an Auxiliary Pioneer',
};

function buildRecommendation(pub, st) {
  const first = pub.firstname || '';
  const female = (pub.sex === 'Female');
  const He = female ? 'She' : 'He', he = female ? 'she' : 'he';
  const his = female ? 'her' : 'his';

  const status = st.status || '';
  const role = st.role || 'None';
  const activity = st.activity || 'Exemplary';

  // Standing scenarios that override the normal recommendation
  if (activity === 'Inactive') {
    return `Currently ${his} circumstances have limited ${his} recent share in the ministry. ${He} has not been active in the ministry recently and could use some loving shepherding and encouragement.`;
  }
  if (activity === 'Irregular') {
    return `${first} has been somewhat irregular in the field ministry and congregation meetings recently and would benefit from continued loving encouragement and shepherding.`;
  }

  const exemplary = activity === 'Exemplary';
  const standing = exemplary ? ' and is exemplary' : ' and is in good standing';
  const sharePhrase = exemplary ? 'an exemplary' : 'a fine';

  const pioneer = PIONEER_PHRASE[status] || '';
  const roleName = role === 'Elder' ? 'an Elder'
    : role === 'Ministerial Servant' ? 'a Ministerial Servant' : '';
  const continueAs = roleName || pioneer;

  // Pioneer and an appointment
  if (pioneer && roleName) {
    return `${He} is serving as ${pioneer} and ${roleName}${standing}. It is recommended ${he} continue to serve as ${continueAs}.`;
  }
  // Appointed servant who is not a pioneer
  if (roleName) {
    return `${He} is serving as ${roleName}${standing}. It is recommended ${he} continue to serve as ${continueAs}.`;
  }
  // Pioneer only
  if (pioneer) {
    return `${first} serves as ${pioneer} and maintains ${sharePhrase} share in the ministry and congregation activity. It is recommended that ${he} continue to serve as ${pioneer}.`;
  }
  // Unbaptized publisher
  if (status === 'Unbaptized Publisher') {
    return `${first} is an unbaptized publisher and is in good standing as ${he} progresses toward dedication and baptism.`;
  }
  // Baptized publisher
  if (exemplary) {
    return `${first} is a baptized publisher and is exemplary in the ministry and ${his} share of congregation activities.`;
  }
  return `${first} is a baptized publisher in good standing.`;
}

function buildClmSentence(pub, st) {
  if (!st.clm) return '';
  const female = (pub.sex === 'Female');
  const He = female ? 'She' : 'He';
  return `${He} comments regularly at the meetings and participates in the CLM student assignments.`;
}

function buildSpeakerParagraph(pub, st) {
  if (!st.publicSpeaker) return '';
  const last = pub.lastname || '';
  let text = '';
  if (st.role === 'Elder') {
    text = `Brother ${last} is an approved public speaker for outgoing talks and handles CLM assignments for qualified Elders.`;
    if (st.circuitSpeaker) {
      text += ' He has also worked in oversight on the circuit and regional level and has handled teaching assignments at assemblies and conventions.';
    }
  } else {
    text = `Brother ${last} is an approved public speaker, having developed and given public talks in our congregation.`;
  }
  return text;
}

function buildLetterText(pub, st) {
  const congName = document.getElementById('loi-cong-name').value.trim();
  const first = pub.firstname || '';
  const fullName = `${pub.firstname || ''} ${pub.lastname || ''}`.trim();

  const paragraphs = [];
  paragraphs.push('Dear Brothers,');

  let intro = `This letter is to introduce ${fullName}, who is transferring from the ${congName} Congregation to the ${st.newCong || '________'} Congregation. `;
  intro += buildRecommendation(pub, st);
  const clm = buildClmSentence(pub, st);
  if (clm) intro += ' ' + clm;
  paragraphs.push(intro);

  const speaker = buildSpeakerParagraph(pub, st);
  if (speaker) paragraphs.push(speaker);

  if (st.notes && st.notes.trim()) paragraphs.push(st.notes.trim());

  const female = (pub.sex === 'Female');
  const him = female ? 'her' : 'him', she = female ? 'she' : 'he';
  paragraphs.push(`We will sincerely miss ${first} and turn ${him} over to your loving care and oversight. We know ${she} will be a great addition to your congregation.`);

  const details = buildDetailLines(pub);
  if (details.length) paragraphs.push(details.join('\n'));

  paragraphs.push(`Please accept our warm Christian love,\nThe Body of Elders\n${congName} Congregation`);

  return paragraphs.join('\n\n');
}

function fullName(pub) {
  return `${pub.firstname || ''} ${pub.lastname || ''}`.trim();
}

// "Alice", "Alice and Bob", "Alice, Bob, and Carol"
function joinNames(names) {
  if (names.length <= 1) return names[0] || '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

// The last name shared by the most members (fallback: first member's last name).
function deriveFamilyLast(pubs) {
  const counts = {};
  for (const pub of pubs) {
    const last = (pub.lastname || '').trim();
    if (last) counts[last] = (counts[last] || 0) + 1;
  }
  let best = pubs[0] ? (pubs[0].lastname || '').trim() : '';
  let bestCount = 0;
  for (const [last, count] of Object.entries(counts)) {
    if (count > bestCount) { best = last; bestCount = count; }
  }
  return best;
}

function buildDetailLines(pub) {
  const details = [];
  if (pub.birth) details.push(`Date of birth: ${formatDateUS(pub.birth)}`);
  if (pub.baptism) details.push(`Date of baptism: ${formatDateUS(pub.baptism)}`);
  if (pub.pioneerid) details.push(`Pioneer ID: ${pub.pioneerid}`);
  const contact = buildContactLines(pub);
  if (contact.length) {
    details.push('Contact Info:');
    details.push(...contact);
  }
  return details;
}

// One member's recommendation for a combined family letter, phrased so it
// always names the person up front (rather than a bare "He/She...").
function memberRecommendationParagraph(pub, st) {
  const first = pub.firstname || '';
  const full = fullName(pub);
  let rec = buildRecommendation(pub, st);
  if (rec.startsWith('He ')) rec = full + ' ' + rec.slice(3);
  else if (rec.startsWith('She ')) rec = full + ' ' + rec.slice(4);
  else if (first && rec.startsWith(first + ' ')) rec = full + ' ' + rec.slice(first.length + 1);
  const clm = buildClmSentence(pub, st);
  if (clm) rec += ' ' + clm;
  return rec;
}

// Combined letter for a household of two or more publishers.
function buildFamilyLetterText(members) {
  const congName = document.getElementById('loi-cong-name').value.trim();
  const pubs = members.map(p => getFullPublisher(p.id));
  const sts = members.map(p => loiState[p.id]);
  const familyLast = deriveFamilyLast(pubs);
  const newCong = (sts.find(s => s.newCong && s.newCong.trim()) || {}).newCong || '';

  const paragraphs = [];
  paragraphs.push('Dear Brothers,');

  const names = joinNames(pubs.map(fullName));
  paragraphs.push(
    `This letter is to introduce the ${familyLast} family (${names}), who are transferring from the ` +
    `${congName} Congregation to the ${newCong || '________'} Congregation.`
  );

  // A recommendation paragraph for each family member, plus any speaker
  // paragraph and personal notes that apply to that member.
  for (let i = 0; i < pubs.length; i++) {
    paragraphs.push(memberRecommendationParagraph(pubs[i], sts[i]));
    const speaker = buildSpeakerParagraph(pubs[i], sts[i]);
    if (speaker) paragraphs.push(speaker);
    if (sts[i].notes && sts[i].notes.trim()) paragraphs.push(`Regarding ${pubs[i].firstname || fullName(pubs[i])}: ${sts[i].notes.trim()}`);
  }

  paragraphs.push(
    `We will sincerely miss the ${familyLast} family and turn them over to your loving care and ` +
    `oversight. We know they will be a great addition to your congregation.`
  );

  // Personal details for each member.
  for (const pub of pubs) {
    const details = buildDetailLines(pub);
    if (details.length) paragraphs.push([fullName(pub), ...details].join('\n'));
  }

  paragraphs.push(`Please accept our warm Christian love,\nThe Body of Elders\n${congName} Congregation`);

  return paragraphs.join('\n\n');
}

// Build the letter text for a group (single publisher or a family).
function buildGroupText(group) {
  if (group.members.length === 1) {
    const p = group.members[0];
    return buildLetterText(getFullPublisher(p.id), loiState[p.id]);
  }
  return buildFamilyLetterText(group.members);
}

function prepareLetterSection(selected) {
  const c = hourglassData.congregation || {};
  const nameInput = document.getElementById('loi-cong-name');
  const addrInput = document.getElementById('loi-cong-address');
  if (!nameInput.value) nameInput.value = cleanCongName(c.name);
  if (!addrInput.value && c.address) addrInput.value = c.address.trim();

  // Drop state for unselected publishers, init state for new ones
  const selectedSet = new Set(selected.map(p => p.id));
  for (const id of Object.keys(loiState)) {
    if (!selectedSet.has(Number(id))) delete loiState[id];
  }
  for (const p of selected) {
    if (!loiState[p.id]) {
      const pub = getFullPublisher(p.id);
      loiState[p.id] = {
        newCong: '',
        status: pub.status || 'Baptized Publisher',
        role: normalizeRole(pub.appt),
        activity: 'Exemplary',
        clm: true,
        publicSpeaker: false,
        circuitSpeaker: false,
        notes: '',
        family: undefined,   // '' = own letter, otherwise a shared family label
      };
    }
  }

  // Suggest family groupings for anyone not yet assigned (publishers who
  // share a home address are almost always a household transferring together).
  assignAutoFamilies(selected);

  loiSelected = selected;
  renderLetterCards(selected);
}

// Auto-assign a shared family label to selected publishers who live at the
// same address. Only fills in publishers that don't already have a choice,
// so it never overrides what the user picked manually.
function assignAutoFamilies(selected) {
  const byAddress = new Map();
  for (const p of selected) {
    const pub = getFullPublisher(p.id);
    if (pub.address_id == null) continue;
    if (!byAddress.has(pub.address_id)) byAddress.set(pub.address_id, []);
    byAddress.get(pub.address_id).push(p.id);
  }

  const used = new Set(selected.map(p => loiState[p.id].family).filter(Boolean));
  let next = 1;
  const nextFreeLabel = () => {
    while (used.has(String(next))) next++;
    const label = String(next);
    used.add(label);
    return label;
  };

  for (const ids of byAddress.values()) {
    if (ids.length < 2) continue;
    const unset = ids.filter(id => loiState[id].family === undefined);
    if (unset.length === 0) continue;
    // Reuse an existing label already applied to this household, else allocate one.
    let label = ids.map(id => loiState[id].family).find(Boolean) || nextFreeLabel();
    for (const id of unset) loiState[id].family = label;
  }

  // Everyone still unset gets their own individual letter.
  for (const p of selected) {
    if (loiState[p.id].family === undefined) loiState[p.id].family = '';
  }
}

// Group the selected publishers by their family label. Publishers with a blank
// label (or a label nobody else shares) get their own individual group.
function computeGroups(selected) {
  const counts = {};
  for (const p of selected) {
    const fam = loiState[p.id].family;
    if (fam) counts[fam] = (counts[fam] || 0) + 1;
  }
  const groups = [];
  const byLabel = {};
  for (const p of selected) {
    const fam = loiState[p.id].family;
    if (fam && counts[fam] > 1) {
      if (!byLabel[fam]) {
        byLabel[fam] = { key: 'fam-' + fam, family: fam, members: [] };
        groups.push(byLabel[fam]);
      }
      byLabel[fam].members.push(p);
    } else {
      groups.push({ key: 'ind-' + p.id, family: '', members: [p] });
    }
  }
  return groups;
}

const STATUS_OPTIONS = [
  'Regular Pioneer',
  'Continuous Auxiliary Pioneer',
  'Auxiliary Pioneer',
  'Special Pioneer',
  'Baptized Publisher',
  'Unbaptized Publisher',
];

const ROLE_OPTIONS = ['None', 'Elder', 'Ministerial Servant'];

const ACTIVITY_OPTIONS = [
  ['Exemplary', 'Exemplary'],
  ['Good', 'In good standing'],
  ['Irregular', 'Irregular (needs encouragement)'],
  ['Inactive', 'Inactive (needs shepherding)'],
];

function normalizeRole(appt) {
  if (appt === 'Elder') return 'Elder';
  if (appt === 'MS' || appt === 'Ministerial Servant') return 'Ministerial Servant';
  return 'None';
}

function buildOptions(values, current) {
  // values: array of strings OR [value, label] pairs
  const opts = values.map(v => Array.isArray(v) ? v : [v, v]);
  // Ensure the current value is present even if not in the predefined list
  if (current && !opts.some(([val]) => val === current)) {
    opts.unshift([current, current]);
  }
  return opts.map(([val, label]) =>
    `<option value="${escapeHtml(val)}" ${val === current ? 'selected' : ''}>${escapeHtml(label)}</option>`
  ).join('');
}

// Options for the family-grouping dropdown shown on every publisher.
function familyOptions(current, count) {
  const opts = [['', 'Own letter']];
  for (let i = 1; i <= Math.max(count, 1); i++) opts.push([String(i), 'Family group ' + i]);
  if (current && !opts.some(([v]) => v === current)) opts.push([current, 'Family group ' + current]);
  return opts.map(([v, l]) =>
    `<option value="${escapeHtml(v)}" ${v === current ? 'selected' : ''}>${escapeHtml(l)}</option>`
  ).join('');
}

// The per-publisher settings block (used both for individuals and for each
// member inside a family card). When showNewCong is false the "Transferring
// to" field is omitted because it is shown once at the family level.
function memberSettingsHtml(p, showNewCong) {
  const pub = getFullPublisher(p.id);
  const st = loiState[p.id];
  const female = pub.sex === 'Female';
  const count = loiSelected.length;
  return `
    <div class="grid sm:grid-cols-2 gap-3 mb-3">
      ${showNewCong ? `
      <div>
        <label class="block text-xs font-medium text-gray-600 mb-1">Transferring to (new congregation)</label>
        <input type="text" value="${escapeHtml(st.newCong)}" placeholder="e.g. Accokeek"
          data-input="loiField" data-id="${escapeHtml(p.id)}" data-field="newCong"
          class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none" />
      </div>` : ''}
      <div>
        <label class="block text-xs font-medium text-gray-600 mb-1">Family letter grouping</label>
        <select data-change="loiField" data-id="${escapeHtml(p.id)}" data-field="family"
          class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none">
          ${familyOptions(st.family, count)}
        </select>
      </div>
      <div>
        <label class="block text-xs font-medium text-gray-600 mb-1">Standing in the ministry</label>
        <select data-change="loiField" data-id="${escapeHtml(p.id)}" data-field="activity"
          class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none">
          ${buildOptions(ACTIVITY_OPTIONS, st.activity)}
        </select>
      </div>
      <div>
        <label class="block text-xs font-medium text-gray-600 mb-1">Publisher status</label>
        <select data-change="loiField" data-id="${escapeHtml(p.id)}" data-field="status"
          class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none">
          ${buildOptions(STATUS_OPTIONS, st.status)}
        </select>
      </div>
      <div>
        <label class="block text-xs font-medium text-gray-600 mb-1">Appointment / servant role</label>
        <select data-change="loiField" data-id="${escapeHtml(p.id)}" data-field="role"
          class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none">
          ${buildOptions(ROLE_OPTIONS, st.role)}
        </select>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-6 mb-3 text-sm">
      <label class="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" ${st.clm ? 'checked' : ''}
          data-change="loiField" data-id="${escapeHtml(p.id)}" data-field="clm"
          class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
        <span class="text-gray-600">Comments at meetings &amp; participates in CLM student assignments</span>
      </label>
    </div>
    ${!female ? `
    <div class="flex flex-wrap items-center gap-6 mb-3 text-sm">
      <label class="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" ${st.publicSpeaker ? 'checked' : ''}
          data-change="loiField" data-id="${escapeHtml(p.id)}" data-field="publicSpeaker"
          class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
        <span class="text-gray-600">Approved public speaker</span>
      </label>
      <label class="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" ${st.circuitSpeaker ? 'checked' : ''}
          data-change="loiField" data-id="${escapeHtml(p.id)}" data-field="circuitSpeaker"
          class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
        <span class="text-gray-600">Circuit / regional teaching assignments</span>
      </label>
    </div>` : ''}
    <div class="mb-3">
      <label class="block text-xs font-medium text-gray-600 mb-1">Additional notes (included as a paragraph in the letter)</label>
      <textarea rows="2" placeholder="Any personal circumstances, history with the congregation, shepherding suggestions..."
        data-input="loiField" data-id="${escapeHtml(p.id)}" data-field="notes"
        class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none">${escapeHtml(st.notes)}</textarea>
    </div>`;
}

function letterTextBlock(group, label) {
  return `
    <div class="mb-3">
      <div class="flex items-center justify-between mb-1">
        <label class="block text-xs font-medium text-gray-600">${label} (editable -- changing the fields above regenerates it)</label>
        <button data-click="regenerateGroup" data-key="${escapeHtml(group.key)}" class="text-xs text-brand-600 hover:text-brand-700 underline">Regenerate</button>
      </div>
      <textarea id="loi-text-${escapeHtml(group.key)}" rows="${group.members.length > 1 ? 16 : 12}"
        data-input="letterText" data-key="${escapeHtml(group.key)}"
        class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none"></textarea>
    </div>`;
}

function renderLetterCards(selected) {
  const container = document.getElementById('loi-cards');
  const groups = computeGroups(selected);

  container.innerHTML = groups.map(group => {
    if (group.members.length > 1) {
      // ---- Family (combined) letter card ----
      const pubs = group.members.map(p => getFullPublisher(p.id));
      const familyLast = deriveFamilyLast(pubs);
      const sharedCong = (group.members
        .map(p => loiState[p.id].newCong)
        .find(v => v && v.trim())) || '';
      const memberSubcards = group.members.map(p => `
        <div class="bg-gray-50 border border-gray-200 rounded-lg p-3">
          <div class="flex items-center justify-between mb-2">
            <h4 class="font-medium text-gray-800">${escapeHtml(p.fullName)}</h4>
            <span class="text-xs text-gray-400">${escapeHtml(getFullPublisher(p.id).status || '')}</span>
          </div>
          ${memberSettingsHtml(p, false)}
        </div>`).join('');

      return `
      <div class="border-2 border-brand-200 rounded-lg p-4 bg-brand-50/40">
        <div class="flex items-center justify-between mb-1">
          <h3 class="font-semibold text-gray-900">Family letter &middot; ${escapeHtml(familyLast)} family</h3>
          <span class="text-xs font-medium text-brand-700 bg-brand-100 px-2 py-0.5 rounded-full">${group.members.length} publishers &middot; one letter</span>
        </div>
        <p class="text-xs text-gray-500 mb-3">${escapeHtml(joinNames(group.members.map(p => p.fullName)))} will be introduced together in a single letter.</p>
        <div class="mb-3">
          <label class="block text-xs font-medium text-gray-600 mb-1">Transferring to (new congregation)</label>
          <input type="text" value="${escapeHtml(sharedCong)}" placeholder="e.g. Accokeek"
            data-input="familyNewCong" data-family="${escapeHtml(group.family)}"
            class="w-full sm:w-1/2 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none" />
        </div>
        <div class="space-y-3 mb-3">${memberSubcards}</div>
        ${letterTextBlock(group, 'Combined family letter text')}
        <div class="text-right">
          <button data-click="downloadGroupPdf" data-key="${escapeHtml(group.key)}"
            class="px-5 py-2 text-sm font-medium text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition">
            Download Family Letter PDF
          </button>
        </div>
      </div>`;
    }

    // ---- Individual letter card ----
    const p = group.members[0];
    return `
    <div class="border border-gray-200 rounded-lg p-4" id="loi-card-${p.id}">
      <div class="flex items-center justify-between mb-3">
        <h3 class="font-semibold text-gray-900">${escapeHtml(p.fullName)}</h3>
        <span class="text-xs text-gray-400">${escapeHtml(getFullPublisher(p.id).status || '')}${getFullPublisher(p.id).appt ? ' · ' + escapeHtml(getFullPublisher(p.id).appt) : ''}</span>
      </div>
      ${memberSettingsHtml(p, true)}
      ${letterTextBlock(group, 'Letter text')}
      <div class="text-right">
        <button data-click="downloadGroupPdf" data-key="${escapeHtml(group.key)}"
          class="px-5 py-2 text-sm font-medium text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition">
          Download Letter PDF
        </button>
      </div>
    </div>`;
  }).join('');

  // Populate letter textareas (kept out of the template string to avoid HTML escaping issues)
  for (const group of groups) {
    if (loiLetterText[group.key] == null) loiLetterText[group.key] = buildGroupText(group);
    const ta = document.getElementById(`loi-text-${group.key}`);
    if (ta) ta.value = loiLetterText[group.key];
  }
}

function findGroupForId(id) {
  return computeGroups(loiSelected).find(g => g.members.some(p => p.id === id));
}

function getGroupByKey(key) {
  return computeGroups(loiSelected).find(g => g.key === key);
}

function updateLoi(id, field, value) {
  loiState[id][field] = value;
  if (field === 'family') {
    // Regrouping changes which letters exist -- rebuild the whole section.
    loiLetterText = {};
    renderLetterCards(loiSelected);
    return;
  }
  const group = findGroupForId(id);
  if (group) regenerateGroup(group.key);
}

function updateFamilyNewCong(family, value) {
  for (const p of loiSelected) {
    if (loiState[p.id].family === family) loiState[p.id].newCong = value;
  }
  const group = computeGroups(loiSelected).find(g => g.family === family && g.members.length > 1);
  if (group) regenerateGroup(group.key);
}

function regenerateGroup(key) {
  const group = getGroupByKey(key);
  if (!group) return;
  loiLetterText[key] = buildGroupText(group);
  const ta = document.getElementById(`loi-text-${key}`);
  if (ta) ta.value = loiLetterText[key];
}

function refreshAllLetters() {
  for (const group of computeGroups(loiSelected)) {
    loiLetterText[group.key] = buildGroupText(group);
    const ta = document.getElementById(`loi-text-${group.key}`);
    if (ta) ta.value = loiLetterText[group.key];
  }
}

// Render arbitrary letter text into a PDF with the congregation letterhead.
function renderLetterPdf(letterText, filename) {
  const congName = document.getElementById('loi-cong-name').value.trim();
  const congAddress = document.getElementById('loi-cong-address').value.trim();

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 72;
  const maxWidth = pageWidth - margin * 2;
  let y = margin;

  // Letterhead
  doc.setFont('times', 'bold');
  doc.setFontSize(14);
  doc.text(congName.toUpperCase() + ' CONGREGATION', pageWidth / 2, y, { align: 'center' });
  y += 18;
  doc.setFont('times', 'normal');
  doc.setFontSize(11);
  for (const line of congAddress.split('\n').map(l => l.trim()).filter(Boolean)) {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 14;
  }
  y += 6;
  doc.setLineWidth(1);
  doc.line(margin, y, pageWidth - margin, y);
  y += 28;

  // Date
  doc.setFontSize(12);
  doc.text(todayLong(), margin, y);
  y += 28;

  // Body
  const paragraphs = letterText.split('\n\n');
  for (const para of paragraphs) {
    const lines = doc.splitTextToSize(para, maxWidth);
    for (const line of lines) {
      if (y > pageHeight - margin) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += 16;
    }
    y += 12;
  }

  doc.save(filename);
}

function downloadGroupPdf(key) {
  const group = getGroupByKey(key);
  if (!group) return;
  const text = loiLetterText[key] != null ? loiLetterText[key] : buildGroupText(group);

  let filename;
  if (group.members.length > 1) {
    const familyLast = (deriveFamilyLast(group.members.map(p => getFullPublisher(p.id))) || 'Family').replace(/\s+/g, '_');
    filename = `Letter_of_Introduction_${familyLast}_Family.pdf`;
  } else {
    const pub = getFullPublisher(group.members[0].id);
    const last = (pub.lastname || 'Unknown').replace(/\s+/g, '_');
    const first = (pub.firstname || '').replace(/\s+/g, '_');
    filename = `Letter_of_Introduction_${last}_${first}.pdf`;
  }
  renderLetterPdf(text, filename);
}

function resetApp() {
  hourglassData = null;
  publishers = [];
  reportCounts = {};
  selectedIds.clear();
  loiState = {};
  loiSelected = [];
  loiLetterText = {};
  fileInput.value = '';
  document.getElementById('search-input').value = '';
  document.getElementById('loi-cong-name').value = '';
  document.getElementById('loi-cong-address').value = '';
  document.getElementById('loi-cards').innerHTML = '';
  goToStep(1);
}

// --- Event handlers (replace inline onclick/oninput/onchange attributes) ---

UI.on('click', 'sort', el => sortBy(el.dataset.key));
UI.on('click', 'goToStep', el => goToStep(Number(el.dataset.step)));
UI.on('click', 'downloadExport', () => downloadExport());
UI.on('click', 'resetApp', () => resetApp());
UI.on('click', 'toggleSelect', el => toggleSelect(Number(el.dataset.id)));
UI.on('click', 'regenerateGroup', el => regenerateGroup(el.dataset.key));
UI.on('click', 'downloadGroupPdf', el => downloadGroupPdf(el.dataset.key));

UI.on('input', 'refreshAllLetters', () => refreshAllLetters());
UI.on('input', 'letterText', el => { loiLetterText[el.dataset.key] = el.value; });
UI.on('input', 'familyNewCong', el => updateFamilyNewCong(el.dataset.family, el.value));

function loiFieldHandler(el) {
  updateLoi(Number(el.dataset.id), el.dataset.field, el.type === 'checkbox' ? el.checked : el.value);
}
UI.on('input', 'loiField', loiFieldHandler);
UI.on('change', 'loiField', loiFieldHandler);
