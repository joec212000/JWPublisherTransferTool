/**
 * Turn New World Scheduler printouts into an Hourglass JSON transfer file.
 *
 * Two PDF layouts are recognized:
 *   - S-21, Congregation's Publisher Record (monthly field service grid)
 *   - Person Detailed Information (the sheet NWS Desktop prints)
 *
 * Callers pass text items already positioned by pdf.js:
 *   { text, x, y } with y measured from the top of the page.
 * Nothing in this file reads a PDF or touches the network.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PdfImport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MONTHS = {
    September: [9, -1],
    October: [10, -1],
    November: [11, -1],
    December: [12, -1],
    January: [1, 0],
    February: [2, 0],
    March: [3, 0],
    April: [4, 0],
    May: [5, 0],
    June: [6, 0],
    July: [7, 0],
    August: [8, 0],
  };

  const MONTH_ABBR = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const PRIVILEGE_KEYS = [
    'attendant', 'aux_chairman', 'cbs', 'cbs_reader', 'chairman',
    'chairman2', 'chairman3', 'cleaning', 'closeprayer', 'conductFS',
    'console', 'dfg', 'fm_discussion', 'fs_assistant', 'hh', 'host',
    'initcall', 'interpreter', 'lac', 'localneeds', 'mics', 'mm_chairman',
    'none', 'openprayer', 'prayer', 'pt', 'pt_out', 'publicMinistry',
    'reading', 'rv', 'security_attendant', 'stage', 'stream', 'study',
    'stutalk', 'treasures', 'video', 'wm_chairman', 'wm_reader',
    'wt_conductor', 'zoom_attendant',
  ];

  const CHECKED = /^(þ|✓|✔|☑|■|✗|✘|x|X)$/;
  const BOX = /^(¨|☐|□|○|o|O|þ|✓|✔|☑|■|✗|✘|x|X)$/;
  const DATE_RE = /^(\d{4})[/-](\d{2})[/-](\d{2})$/;
  const NUMBER_RE = /^\d+(?:\.\d+)?$/;
  const SUFFIX_RE = /^(Jr|Sr|II|III|IV)\.?$/i;
  const CITY_RE = /^(.*?),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/;

  function isBox(text) { return BOX.test((text || '').trim()); }
  function isChecked(text) { return CHECKED.test((text || '').trim()); }

  function isoDate(value) {
    const m = DATE_RE.exec((value || '').trim());
    return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
  }

  function formatPhone(raw) {
    if (raw == null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    let digits = trimmed.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
    if (digits.length === 10) {
      return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
    return trimmed;
  }

  function splitName(text) {
    const cleaned = (text || '').replace(/\s+/g, ' ').trim();
    const out = { firstname: '', middlename: '', lastname: '', suffix: '' };
    if (!cleaned) return out;
    if (cleaned.includes(',')) {
      const [left, right] = cleaned.split(',');
      const leftParts = left.trim().split(/\s+/);
      const suffix = leftParts.length > 1 && SUFFIX_RE.test(leftParts[leftParts.length - 1])
        ? leftParts.pop() : '';
      out.lastname = leftParts.join(' ');
      out.suffix = suffix;
      const rightParts = right.trim().split(/\s+/).filter(Boolean);
      out.firstname = rightParts.shift() || '';
      out.middlename = rightParts.join(' ');
      return out;
    }
    const parts = cleaned.split(' ');
    const suffix = parts.length > 2 && SUFFIX_RE.test(parts[parts.length - 1]) ? parts.pop() : '';
    out.suffix = suffix;
    if (parts.length === 1) {
      out.firstname = parts[0];
      return out;
    }
    out.firstname = parts.shift();
    out.lastname = parts.pop();
    out.middlename = parts.join(' ');
    return out;
  }

  function near(items, y, tol) {
    return items.filter(item => Math.abs(item.y - y) <= tol);
  }

  function checkboxForLabel(items, labelItem) {
    const candidates = near(items, labelItem.y, 3).filter(item =>
      item !== labelItem && isBox(item.text) && item.x < labelItem.x && labelItem.x - item.x < 48
    );
    candidates.sort((a, b) => b.x - a.x);
    return candidates[0] || null;
  }

  function labelValue(items, labelText, yTol) {
    const label = items.find(item => item.text === labelText);
    if (!label) return { found: false, value: '' };
    const value = near(items, label.y, yTol == null ? 2 : yTol)
      .filter(item => item.x > label.x + 8 && item.text !== ':' && !isBox(item.text))
      .sort((a, b) => a.x - b.x)
      .map(item => item.text)
      .join(' ')
      .trim();
    return { found: true, value };
  }

  function blankPartial(source, fileName) {
    return {
      source,
      fileName,
      firstname: '', middlename: '', lastname: '', suffix: '',
      sex: '', birth: '', baptism: '', baptismBlank: false,
      anointed: false, anointedKnown: false,
      elder: false, ministerialServant: false,
      regularPioneer: false, specialPioneer: false, fieldMissionary: false,
      pioneerText: '', privilegeText: '', genderText: '',
      email: '', cellphone: '', homephone: '', otherphone: '',
      address1: '', city: '', state: '', postalcode: '',
      familyName: '', group: '', activity: '', clm: '', notes: '', spiritualNotes: '',
      assignments: [],
      familyMembers: [],
      emergencyContacts: [],
      reports: [],
      warnings: [],
    };
  }

  function pageText(items) {
    return items.map(item => item.text).join('\n');
  }

  function classify(items) {
    const text = pageText(items);
    if (text.includes("PUBLISHER RECORD") || /(^|\n)S-21\b/.test(text)) return 's21';
    if (text.includes('Person Detailed Information') || text.includes('Printed by NWS')) return 'person';
    return '';
  }

  function parseS21(items, fileName) {
    const pub = blankPartial('s21', fileName);
    const name = labelValue(items, 'Name');
    if (name.found) Object.assign(pub, splitName(name.value));

    const birth = labelValue(items, 'Date of birth');
    if (birth.found) pub.birth = isoDate(birth.value.split(/\s+/)[0] || '');

    const baptism = labelValue(items, 'Date of Baptism');
    if (baptism.found) {
      pub.baptism = isoDate(baptism.value.split(/\s+/)[0] || '');
      pub.baptismBlank = !pub.baptism;
    }

    for (const label of ['Male', 'Female']) {
      const item = items.find(entry => entry.text === label && entry.x > 300);
      if (!item) continue;
      const box = checkboxForLabel(items, item);
      if (box && isChecked(box.text)) pub.sex = label;
    }

    const sheep = items.find(entry => entry.text === 'Other sheep');
    const anointed = items.find(entry => entry.text === 'Anointed' && entry.x > 300);
    if (sheep) {
      const box = checkboxForLabel(items, sheep);
      if (box && isChecked(box.text)) { pub.anointed = false; pub.anointedKnown = true; }
    }
    if (anointed) {
      const box = checkboxForLabel(items, anointed);
      if (box && isChecked(box.text)) { pub.anointed = true; pub.anointedKnown = true; }
    }

    const roles = [
      ['Elder', 'elder'],
      ['Ministerial Servant', 'ministerialServant'],
      ['Regular Pioneer', 'regularPioneer'],
      ['Special Pioneer', 'specialPioneer'],
      ['Field Missionary', 'fieldMissionary'],
    ];
    for (const [label, key] of roles) {
      const item = items.find(entry => entry.text === label);
      if (!item) continue;
      const box = checkboxForLabel(items, item);
      if (box && isChecked(box.text)) pub[key] = true;
    }

    const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
    let serviceYear = null;
    let blockOpen = false;
    let blankYearBlock = false;
    const consumed = new Set();

    for (const item of sorted) {
      if (item.text === 'Service Year') {
        serviceYear = null;
        blockOpen = true;
        continue;
      }
      if (blockOpen && /^\d{4}$/.test(item.text) && item.x < 120) {
        serviceYear = Number(item.text);
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(MONTHS, item.text) || item.x > 80 || consumed.has(item)) continue;
      consumed.add(item);
      if (!serviceYear) {
        blankYearBlock = true;
        continue;
      }
      const row = readMonthRow(items, item, serviceYear);
      if (row) pub.reports.push(row);
    }

    if (blankYearBlock) {
      pub.warnings.push(`${fileName}: a service-year grid on the S-21 has no year printed, so its months were left out. Add them by hand if you need them.`);
    }
    if (!pub.firstname && !pub.lastname) {
      pub.warnings.push(`No publisher name could be read from the S-21 in ${fileName}. Type the name in below.`);
    }
    return pub;
  }

  function readMonthRow(items, monthItem, serviceYear) {
    const [month, yearOffset] = MONTHS[monthItem.text];
    let shared = false;
    let aux = false;
    let studies = null;
    let hours = null;
    const remarks = [];

    for (const item of near(items, monthItem.y, 2.5)) {
      if (item === monthItem) continue;
      if (isBox(item.text)) {
        if (item.x < 210) shared = isChecked(item.text);
        else if (item.x < 340) aux = isChecked(item.text);
        continue;
      }
      if (NUMBER_RE.test(item.text)) {
        if (item.x < 300) studies = Number(item.text);
        else if (item.x < 460) hours = Number(item.text);
        continue;
      }
      if (item.x > 450 && item.text !== 'Remarks' && item.text !== 'Total') remarks.push(item.text);
    }

    if (!shared && !aux && studies == null && hours == null) return null;
    return {
      year: serviceYear + yearOffset,
      month,
      serviceYear,
      monthName: monthItem.text,
      shared,
      aux,
      studies,
      hours,
      hoursBlank: hours == null && (shared || aux),
      pioneer: '',
      remarks: remarks.join(' ').trim(),
      include: true,
    };
  }

  function clusterLines(items) {
    const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    for (const item of sorted) {
      const line = lines[lines.length - 1];
      if (line && Math.abs(line.y - item.y) <= 2) line.items.push(item);
      else lines.push({ y: item.y, items: [item] });
    }
    return lines;
  }

  function parsePerson(items, fileName) {
    const pub = blankPartial('person', fileName);
    const lines = clusterLines(items);
    let section = 'fields';
    const familyLines = [];
    const emergencyLines = [];
    const assignLines = [];

    for (const line of lines) {
      const text = line.items.map(item => item.text).join(' ').trim();
      const head = line.items[0] ? line.items[0].text : '';

      if (head === 'Person Detailed Information' || text.startsWith('Person Detailed Information')) {
        const cong = line.items.find(item => item.x > 400);
        if (cong) pub.congregationName = cong.text.trim();
        continue;
      }
      if (head === 'Believing Family Members') { section = 'family'; continue; }
      if (head === 'Emergency Contacts') { section = 'emergency'; continue; }
      if (head === 'Spiritual') { section = 'fields'; continue; }
      if (head === 'Assign') { section = 'assign'; continue; }
      if (head === 'Information' || text.startsWith('Printed by NWS')) continue;

      if (section === 'family') { familyLines.push(line); continue; }
      if (section === 'emergency') { emergencyLines.push(line); continue; }
      if (section === 'assign') { assignLines.push(line); continue; }

      readFieldLine(pub, line);
    }

    pub.familyMembers = parsePeopleBlock(familyLines);
    pub.emergencyContacts = parsePeopleBlock(emergencyLines).map(person => ({
      name: [person.firstname, person.middlename, person.lastname, person.suffix].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
        || person.name,
      cellphone: person.cellphone,
      homephone: person.homephone,
      otherphone: person.otherphone,
      email: person.email,
    })).filter(contact => contact.name);

    pub.assignments = assignLines.map(line =>
      line.items.slice().sort((a, b) => a.x - b.x).map(item => item.text).join('  ·  ')
    ).filter(Boolean);

    if (!pub.firstname && !pub.lastname) {
      pub.warnings.push(`No publisher name could be read from the person sheet in ${fileName}. Type the name in below.`);
    }
    return pub;
  }

function readFieldLine(pub, line) {
  let left = line.items.filter(item => item.x < 310);
  const right = line.items.filter(item => item.x >= 310);
  // The city/state line sits under Address with no label of its own.
  if (left.length === 1 && CITY_RE.test(left[0].text) && pub.address1 && !pub.city) {
    applyCity(pub, left[0].text);
    left = [];
  }
  for (const pair of [readPair(left), readPair(right)]) {
    if (pair) applyField(pub, pair.label, pair.value);
  }
}

  function readPair(items) {
    if (!items.length) return null;
    const label = items[0].text.replace(/:$/, '');
    const value = items.slice(1).map(item => item.text).join(' ').trim();
    return { label, value };
  }

  function applyCity(pub, text) {
    const match = CITY_RE.exec(text.trim());
    if (!match) return;
    pub.city = match[1].trim();
    pub.state = match[2].toUpperCase();
    pub.postalcode = match[3];
  }

  function applyPhone(pub, value) {
    const match = /^(mobile|cell|home|work)\s*:\s*(.+)$/i.exec(value.trim());
    const kind = match ? match[1].toLowerCase() : 'mobile';
    const number = match ? match[2].trim() : value.trim();
    if (!number) return;
    if (kind === 'home') pub.homephone = pub.homephone || number;
    else if (kind === 'work') pub.otherphone = pub.otherphone || number;
    else pub.cellphone = pub.cellphone || number;
  }

  function applyField(pub, label, value) {
    switch (label) {
      case 'Name':
        if (!pub.firstname && !pub.lastname) Object.assign(pub, splitName(value));
        break;
      case 'Family':
        pub.familyName = value;
        break;
      case 'Address':
        pub.address1 = value;
        break;
      case 'Phone':
        applyPhone(pub, value);
        break;
      case 'Email':
        pub.email = value;
        break;
      case 'Date of birth':
        pub.birth = isoDate(value);
        break;
      case 'Gender':
        pub.genderText = value;
        if (/^female$/i.test(value)) pub.sex = 'Female';
        else if (/^male$/i.test(value)) pub.sex = 'Male';
        break;
      case 'Notes':
        pub.notes = value;
        break;
      case 'Group':
        pub.group = value;
        break;
      case 'Active':
        pub.activity = value;
        break;
      case 'Privilege':
        pub.privilegeText = value;
        break;
      case 'CLM Student':
        pub.clm = value;
        break;
      case 'Date Immersed':
        pub.baptism = isoDate(value);
        pub.baptismBlank = !pub.baptism;
        break;
      case 'Anointed':
        if (/other sheep/i.test(value)) { pub.anointed = false; pub.anointedKnown = true; }
        else if (/anointed/i.test(value)) { pub.anointed = true; pub.anointedKnown = true; }
        break;
      case 'Pioneer':
        pub.pioneerText = value;
        break;
      case 'Spiritual Notes':
        pub.spiritualNotes = value;
        break;
      default:
        break;
    }
  }

  function parsePeopleBlock(lines) {
    const columns = [[], []];
    for (const line of lines) {
      const left = line.items.filter(item => item.x < 190).map(item => item.text).join(' ').trim();
      const right = line.items.filter(item => item.x >= 190).map(item => item.text).join(' ').trim();
      if (left) columns[0].push(left);
      if (right) columns[1].push(right);
    }
    return columns.map(parsePersonLines).filter(Boolean);
  }

  function parsePersonLines(textLines) {
    if (!textLines.length) return null;
    const person = {
      name: '', firstname: '', middlename: '', lastname: '', suffix: '',
      birth: '', cellphone: '', homephone: '', otherphone: '', email: '',
      include: false, status: '', sex: '',
    };
    for (const line of textLines) {
      let match;
      if ((match = /^Date of birth:\s*(\d{4}[/-]\d{2}[/-]\d{2})/i.exec(line))) {
        person.birth = isoDate(match[1]);
      } else if ((match = /^\((m|h|w)\)\s*(.+)$/i.exec(line))) {
        const number = match[2].trim();
        if (match[1].toLowerCase() === 'm') person.cellphone = number;
        else if (match[1].toLowerCase() === 'h') person.homephone = number;
        else person.otherphone = number;
      } else if ((match = /^Email:\s*(.*)$/i.exec(line))) {
        person.email = match[1].trim();
      } else if (!person.name) {
        person.name = line;
      }
    }
    if (!person.name) return null;
    Object.assign(person, splitName(person.name));
    return person;
  }

function nameKey(pub) {
  const last = (pub.lastname || '').toLowerCase().replace(/[^a-z]/g, '');
  const first = (pub.firstname || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!last && !first) return '';
  return `${last}|${first}`;
}

function familyKey(member) {
  return [member.lastname, member.suffix, member.firstname, member.birth]
    .map(part => (part || '').toLowerCase().replace(/[^a-z0-9]/g, ''))
    .join('|');
}

  const FIELD_LABELS = {
    firstname: 'First name', middlename: 'Middle name', lastname: 'Last name', suffix: 'Suffix',
    sex: 'Sex', birth: 'Date of birth', baptism: 'Date of baptism',
    email: 'Email', cellphone: 'Mobile phone', homephone: 'Home phone', otherphone: 'Other phone',
    address1: 'Address', city: 'City', state: 'State', postalcode: 'Postal code',
    familyName: 'Family name', group: 'Field service group', activity: 'Activity',
    clm: 'CLM student', notes: 'Notes', spiritualNotes: 'Spiritual notes',
    pioneerText: 'Pioneer status', privilegeText: 'Privileges',
  };

  // Same value, written differently: capital letters, spacing, punctuation, phone formatting.
  function sameValue(field, a, b) {
    const strip = /phone/i.test(field)
      ? value => String(value).replace(/\D/g, '')
      : value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
    return strip(a) === strip(b);
  }

  function prefer(target, source, field) {
    const value = source[field];
    if (value == null || value === '') return;
    if (target[field] == null || target[field] === '') target[field] = value;
    else if (!sameValue(field, target[field], value)) {
      target.warnings.push(
        `${FIELD_LABELS[field] || field} is different on the two PDFs: "${target[field]}" and "${value}". ` +
        `"${target[field]}" is being used. Change it in the form below if that is wrong.`
      );
    }
  }

  function describeMonth(report) {
    const hours = report.hours == null ? 'no hours' : `${formatHoursText(report.hours)} h`;
    const studies = report.studies == null ? '' : `, ${report.studies} stud${report.studies === 1 ? 'y' : 'ies'}`;
    return hours + studies;
  }

  function formatHoursText(hours) {
    return Number.isInteger(hours) ? String(hours) : String(Math.round(hours * 100) / 100);
  }

  function finishPublisher(pub) {
    if (pub.regularPioneer || /regular pioneer/i.test(pub.pioneerText || '')) pub.status = 'Regular Pioneer';
    else if (pub.specialPioneer || /special pioneer/i.test(pub.pioneerText || '')) pub.status = 'Special Pioneer';
    else if (/continuous auxiliary/i.test(pub.pioneerText || '')) pub.status = 'Continuous Auxiliary Pioneer';
    else if (/auxiliary pioneer/i.test(pub.pioneerText || '')) pub.status = 'Auxiliary Pioneer';
    else if (/unbaptized/i.test(pub.privilegeText || '') || (pub.baptismBlank && !pub.baptism)) pub.status = 'Unbaptized Publisher';
    else pub.status = 'Baptized Publisher';

    if (pub.elder || /^elder$/i.test(pub.privilegeText || '')) pub.appt = 'Elder';
    else if (pub.ministerialServant || /ministerial servant/i.test(pub.privilegeText || '')) pub.appt = 'MS';
    else pub.appt = '';

    for (const report of pub.reports) {
      if (report.aux) report.pioneer = 'Auxiliary';
      else if (pub.status === 'Regular Pioneer' || pub.status === 'Special Pioneer') report.pioneer = 'Regular';
      else if (pub.status === 'Auxiliary Pioneer' || pub.status === 'Continuous Auxiliary Pioneer') report.pioneer = 'Auxiliary';
      else report.pioneer = '';
      if (report.hoursBlank) {
        const label = `${MONTH_ABBR[report.month]} ${report.year}`;
        report.note = `${label}: shared in ministry is checked and the hours cell is blank, so hours were left empty (imported as 0). Fill the cell if you know the number.`;
      }
    }

    pub.reports.sort((a, b) => (a.year - b.year) || (a.month - b.month));
    const seen = new Map();
    pub.reports = pub.reports.filter(report => {
      const key = `${report.year}-${report.month}`;
      const first = seen.get(key);
      if (first) {
        if (first.hours !== report.hours || first.studies !== report.studies) {
          pub.warnings.push(
            `${MONTH_ABBR[report.month]} ${report.year} is on more than one S-21 with different numbers ` +
            `(${describeMonth(first)} and ${describeMonth(report)}). The first is being used. Check that row in the table below.`
          );
        }
        return false;
      }
      seen.set(key, report);
      return true;
    });

    const commentLines = [];
    if (pub.familyName) commentLines.push(`Family: ${pub.familyName}`);
    if (pub.group) commentLines.push(`Field service group: ${pub.group}`);
    if (pub.activity) commentLines.push(`Activity: ${pub.activity}`);
    if (pub.clm) commentLines.push(`CLM student: ${pub.clm}`);
    if (pub.spiritualNotes) commentLines.push(pub.spiritualNotes);
    if (pub.fieldMissionary) commentLines.push('Field missionary on the S-21.');
    if (pub.notes) commentLines.push(pub.notes);
    pub.comments = commentLines.join('\n');
    return pub;
  }

  function mergePartials(partials) {
    const pub = blankPartial('merged', '');
    const ordered = [
      ...partials.filter(item => item.source === 'person'),
      ...partials.filter(item => item.source === 's21'),
    ];
    const sources = [];

    for (const part of ordered) {
      if (part.fileName && !sources.includes(part.source === 's21' ? `S-21 (${part.fileName})` : `Person information (${part.fileName})`)) {
        sources.push(part.source === 's21' ? `S-21 (${part.fileName})` : `Person information (${part.fileName})`);
      }
      ['firstname', 'middlename', 'lastname', 'suffix', 'sex', 'birth', 'baptism',
        'email', 'cellphone', 'homephone', 'otherphone', 'address1', 'city', 'state', 'postalcode',
        'familyName', 'group', 'activity', 'clm', 'notes', 'spiritualNotes', 'pioneerText', 'privilegeText',
      ].forEach(field => prefer(pub, part, field));

      pub.elder = pub.elder || part.elder;
      pub.ministerialServant = pub.ministerialServant || part.ministerialServant;
      pub.regularPioneer = pub.regularPioneer || part.regularPioneer;
      pub.specialPioneer = pub.specialPioneer || part.specialPioneer;
      pub.fieldMissionary = pub.fieldMissionary || part.fieldMissionary;
      pub.baptismBlank = pub.baptismBlank || part.baptismBlank;
      if (part.anointedKnown) {
        pub.anointed = part.anointed;
        pub.anointedKnown = true;
      }
      pub.reports.push(...part.reports);
      pub.warnings.push(...part.warnings);
      for (const member of part.familyMembers) {
        const key = familyKey(member);
        if (!pub.familyMembers.some(existing => familyKey(existing) === key)) pub.familyMembers.push(member);
      }
      for (const contact of part.emergencyContacts) {
        if (!pub.emergencyContacts.some(existing => existing.name === contact.name)) pub.emergencyContacts.push(contact);
      }
      if (part.assignments && part.assignments.length) pub.assignments = part.assignments;
      if (part.congregationName && !pub.congregationName) pub.congregationName = part.congregationName;
    }

    pub.sources = sources;
    pub.hasS21 = partials.some(item => item.source === 's21');
    pub.hasPerson = partials.some(item => item.source === 'person');
    return finishPublisher(pub);
  }

  // Different pdf.js versions disagree on whether a label and its colon are one
  // text item ("Name:") or two ("Name", ":"). The parser looks labels up by their
  // exact text, so always use the two-item form.
  function normalizeItems(items) {
    const out = [];
    for (const item of items) {
      const text = item.text;
      if (typeof text === 'string' && text.length > 1 && text.endsWith(':')) {
        const label = text.slice(0, -1).trimEnd();
        if (label) {
          out.push(Object.assign({}, item, { text: label }));
          const width = Number.isFinite(item.width) ? item.width : 0;
          out.push(Object.assign({}, item, { text: ':', x: item.x + Math.max(width - 3, label.length * 4) }));
          continue;
        }
      }
      out.push(item);
    }
    return out;
  }

  const MAX_NAMELESS_PER_FILE = 5;

  function parseNwsPages(pages) {
    const groups = new Map();
    const warnings = [];
    const files = new Map();
    let congregationName = '';
    let anonymous = 0;

    for (const rawPage of pages) {
      const page = Object.assign({}, rawPage, { items: normalizeItems(rawPage.items || []) });
      if (!files.has(page.fileName)) files.set(page.fileName, { recognized: 0, skipped: [], withText: 0, blank: 0, nameless: [] });
      const stats = files.get(page.fileName);
      if (page.items.length) stats.withText += 1;
      const kind = classify(page.items);
      if (!kind) {
        stats.skipped.push(page.pageNumber);
        continue;
      }
      stats.recognized += 1;
      const partial = kind === 's21'
        ? parseS21(page.items, page.fileName)
        : parsePerson(page.items, page.fileName);
      // An S-21 with no name, no dates and no months is an empty form. Skip it
      // instead of making a blank publisher out of it.
      if (kind === 's21' && !partial.firstname && !partial.lastname && !partial.birth &&
          !partial.baptism && !partial.reports.length) {
        stats.blank += 1;
        continue;
      }
      if (partial.congregationName && !congregationName) congregationName = partial.congregationName;
      const key = nameKey(partial);
      if (!key) {
        // Cannot be matched with anything else. Decided per file below.
        stats.nameless.push(partial);
        continue;
      }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(partial);
    }

    // A few pages with no readable name each become their own card to fix by
    // hand. Dozens means the file is laid out differently from what the reader
    // expects, and dozens of empty cards would only bury the real ones.
    for (const [fileName, stats] of files) {
      if (stats.nameless.length > MAX_NAMELESS_PER_FILE) {
        warnings.push(
          `${fileName}: ${stats.nameless.length} pages have no name the tool can read, so they were skipped. ` +
          'This usually means the PDF is laid out differently from an NW Scheduler printout. ' +
          'Print the S-21 straight from NW Scheduler and try again.'
        );
        continue;
      }
      for (const partial of stats.nameless) {
        anonymous += 1;
        groups.set(`unknown-${anonymous}`, [partial]);
      }
    }

const publishers = [];
  for (const partials of groups.values()) publishers.push(mergePartials(partials));
    publishers.sort((a, b) => `${a.lastname} ${a.firstname}`.localeCompare(`${b.lastname} ${b.firstname}`));

    const unrecognized = [];
    for (const [fileName, stats] of files) {
      if (stats.blank) {
        warnings.push(
          `${fileName}: ${stats.blank} empty S-21 page${stats.blank === 1 ? '' : 's'} (no name and no months) ${stats.blank === 1 ? 'was' : 'were'} skipped.`
        );
      }
      if (stats.recognized === 0) {
        unrecognized.push(fileName);
        warnings.push(stats.withText === 0
          ? `${fileName} has no text that can be read. If it is a scan or a photo of a printout, it cannot be used. Save or print the PDF straight from NW Scheduler instead.`
          : `${fileName} is not an S-21 or a Person Information sheet, so the whole file was skipped.`);
      } else if (stats.skipped.length) {
        const list = stats.skipped.join(', ');
        warnings.push(
          `${fileName}: page${stats.skipped.length === 1 ? '' : 's'} ${list} ${stats.skipped.length === 1 ? 'was' : 'were'} not recognized and ` +
          `${stats.skipped.length === 1 ? 'was' : 'were'} skipped. The other pages were used. If ${stats.skipped.length === 1 ? 'that page' : 'those pages'} ` +
          'continue a person sheet, add the missing details by hand.'
        );
      }
    }

    return { congregationName, publishers, warnings: dedupe(warnings), unrecognized };
  }

  /**
   * Everything the user should look at before downloading, in plain language.
   * severity 'check'  = something may be wrong or missing and affects the import.
   * severity 'note'   = good to know, nothing is wrong.
   * Returns { general: [{severity, text}], publishers: [{index, name, notes}], checkCount, noteCount }.
   */
  function reviewNotes(model) {
    const general = dedupe(model.warnings || []).map(text => ({ severity: 'check', text }));
    const publishers = [];
    (model.publishers || []).forEach((pub, index) => {
      const notes = [];
      const check = text => notes.push({ severity: 'check', text });
      const note = text => notes.push({ severity: 'note', text });

      for (const text of dedupe(pub.warnings || [])) check(text);

      if (pub.hasS21 === false) {
        check('There is no S-21 for this person, so no field service reports will be imported. Add their S-21 PDF to include the months.');
      } else if (pub.hasS21 && !pub.reports.length) {
        note('The S-21 had no months filled in, so there are no field service reports to import.');
      }
      if (pub.hasPerson === false) {
        note('There is no Person Information sheet for this person, so the address, phone numbers, emergency contacts and family are empty. Add that PDF if you want them.');
      }

      const blank = pub.reports.filter(report => report.include && report.hoursBlank);
      if (blank.length) {
        const months = blank.map(monthLabel).join(', ');
        check(
          `${blank.length} month${blank.length === 1 ? ' has' : 's have'} the "shared in ministry" box checked but no hours printed (${months}). ` +
          'They are highlighted in the table and will import as 0 hours unless you fill them in.'
        );
      }
      const impossible = pub.reports.filter(report => report.include && Number(report.hours) > 744);
      const high = pub.reports.filter(report => report.include && Number(report.hours) > 300 && Number(report.hours) <= 744);
      if (impossible.length) {
        check(`${impossible.map(monthLabel).join(', ')}: more hours than there are in a month. This is probably a typing mistake on the S-21. Correct it in the table.`);
      }
      if (high.length) {
        check(`${high.map(monthLabel).join(', ')}: the hours are unusually high (over 300). Make sure the number was read correctly.`);
      }

      if (!pub.baptism && pub.status === 'Baptized Publisher') {
        check('The status is Baptized Publisher, but no baptism date was found. Check the status and enter the date if you have it.');
      }
      if (!pub.sex) note('Sex is not set. Choose it before you download.');
      if (!pub.birth) note('No date of birth was found.');

      if (notes.length) {
        const name = [pub.firstname, pub.lastname].filter(Boolean).join(' ') || `Publisher ${index + 1}`;
        publishers.push({ index, name, notes });
      }
    });
    const all = general.concat(...publishers.map(entry => entry.notes));
    return {
      general,
      publishers,
      checkCount: all.filter(entry => entry.severity === 'check').length,
      noteCount: all.filter(entry => entry.severity === 'note').length,
    };
  }

  function dedupe(list) {
    const seen = new Set();
    return list.filter(item => {
      if (!item || seen.has(item)) return false;
      seen.add(item);
      return true;
    });
  }

  function emptyPrivileges() {
    const privileges = {};
    for (const key of PRIVILEGE_KEYS) privileges[key] = [];
    return privileges;
  }

  function hoursNumber(value) {
    if (value == null || value === '') return 0;
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function formatHours(hours) {
    if (Number.isInteger(hours)) return String(hours);
    return String(Math.round(hours * 100) / 100);
  }

  function publisherRecord(pub, id, addressId, congregationId, emergencyStart) {
    const contacts = [];
    let nextId = emergencyStart;
    for (const contact of pub.emergencyContacts || []) {
      if (!contact.name || !String(contact.name).trim()) continue;
      contacts.push({
        id: nextId++,
        name: String(contact.name).trim(),
        line1: null, line2: null, city: null, state: null, postalcode: null, country: null,
        email: contact.email || null,
        cellphone: formatPhone(contact.cellphone),
        homephone: formatPhone(contact.homephone),
        otherphone: formatPhone(contact.otherphone),
        comments: null,
      });
    }
    return {
      record: {
        id,
        uuid: uuid(),
        firstname: pub.firstname || '',
        lastname: pub.lastname || '',
        middlename: pub.middlename || null,
        suffix: pub.suffix || null,
        sex: pub.sex || null,
        birth: pub.birth || null,
        baptism: pub.baptism || null,
        pioneerid: null,
        appt: pub.appt || null,
        email: pub.email || null,
        cellphone: formatPhone(pub.cellphone),
        homephone: formatPhone(pub.homephone),
        otherphone: formatPhone(pub.otherphone),
        address_id: addressId,
        comments: pub.comments ? pub.comments : null,
        congregations_id: congregationId,
        status: pub.status || null,
        anointed: !!pub.anointed,
        emergencycontacts: contacts,
        tags: [],
        permissionusergroups: [],
      },
      nextEmergencyId: nextId,
    };
  }

  function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
      const n = Math.random() * 16 | 0;
      return (ch === 'x' ? n : (n & 0x3 | 0x8)).toString(16);
    });
  }

  function buildHourglassJson(model) {
    const congregationId = 1;
    const number = parseInt(model.congregationNumber, 10);
    const addresses = [];
    const publishers = [];
    const reports = [];
    let nextUser = 1;
    let nextAddress = 1;
    let nextReport = 1;
    let nextEmergency = 1;

    const people = [];
    for (const pub of model.publishers || []) {
      people.push(pub);
      for (const member of pub.familyMembers || []) {
        if (!member.include) continue;
        people.push({
          firstname: member.firstname,
          middlename: member.middlename,
          lastname: member.lastname,
          suffix: member.suffix,
          sex: member.sex,
          birth: member.birth,
          baptism: '',
          anointed: false,
          status: member.status || null,
          appt: '',
          email: member.email,
          cellphone: member.cellphone,
          homephone: member.homephone,
          otherphone: member.otherphone,
          address1: pub.address1,
          city: pub.city,
          state: pub.state,
          postalcode: pub.postalcode,
          comments: 'Included from believing family members on the NWS person sheet.',
          emergencyContacts: [],
          reports: [],
        });
      }
    }

    for (const pub of people) {
      let addressId = null;
      if (pub.address1 || pub.city || pub.state || pub.postalcode) {
        const existing = addresses.find(addr =>
          addr.line1 === (pub.address1 || null) &&
          addr.city === (pub.city || null) &&
          addr.state === (pub.state || null) &&
          addr.postalcode === (pub.postalcode || null)
        );
        if (existing) addressId = existing.id;
        else {
          addressId = nextAddress++;
          addresses.push({
            id: addressId,
            line1: pub.address1 || null,
            line2: null,
            city: pub.city || null,
            state: pub.state || null,
            postalcode: pub.postalcode || null,
            country: pub.state ? 'US' : null,
            location: null,
          });
        }
      }

      const built = publisherRecord(pub, nextUser++, addressId, congregationId, nextEmergency);
      nextEmergency = built.nextEmergencyId;
      publishers.push(built.record);

      for (const report of pub.reports || []) {
        if (report.include === false) continue;
        const hours = hoursNumber(report.hours);
        const studies = report.studies == null || report.studies === '' ? null : Number(report.studies);
        const month = String(report.month).padStart(2, '0');
        reports.push({
          id: nextReport++,
          user: { id: built.record.id },
          month: Number(report.month),
          year: Number(report.year),
          placements: null,
          videoshowings: null,
          minutes: Math.round(hours * 60),
          minutes_as_hours: formatHours(hours),
          pioneer: report.pioneer || null,
          returnvisits: null,
          studies: Number.isFinite(studies) ? studies : null,
          credithours: null,
          remarks: report.remarks || null,
          submitted_month: `${report.year}-${month}`,
          reported_at: null,
          reported_by: built.record.id,
        });
      }
    }

    return {
      congregation: {
        id: congregationId,
        number: Number.isFinite(number) ? number : null,
        name: model.congregationName || '',
        address: null,
        phone: null,
        locale: { id: 1, code: 'en', name: 'English', symbol: 'E' },
      },
      publishers,
      addresses,
      fsGroups: [],
      attendance: { attendance: [], attendanceGroups: [] },
      reports,
      notPublishers: [],
      monthlyTotals: [],
      privileges: emptyPrivileges(),
      territories: [],
      territoryRecords: [],
    };
  }

  function monthLabel(report) {
    return `${MONTH_ABBR[report.month] || report.month} ${report.year}`;
  }

  // Column order matches an NW Scheduler "Export Persons" CSV, including publisher reports
  // and emergency contacts. Hourglass imports these files.
  const PERSON_COLUMNS = [
    'PersonID', 'FirstName', 'MiddleName', 'LastName', 'DisplayName',
    'PhoneHome', 'PhoneMobile', 'PhoneWork', 'Address', 'Latitude', 'Longitude',
    'Email', 'Email2', 'Gender', 'DOB', 'DateOfBaptism', 'FamilyHead', 'FamilyID',
    'FieldServiceGroupID', 'GroupName', 'GroupResponsibility', 'CLMStudent', 'AllowedHall',
    'Anointed', 'ElderlyInfirm', 'Child', 'Blind', 'Deaf', 'CustomInformation1',
    'Incarcerated', 'DisableNWPAppAccess', 'RemovePersonalInformationFromApp', 'Moved',
    'Privilege', 'DateOfPrivilege', 'Active', 'Regular', 'DateOfFirstMonth', 'PioneerStatus',
    'Removed', 'DateOfRemoved', 'CustomSpiritual1', 'CustomSpiritual1Date', 'CustomSpiritual2',
    'CustomSpiritual2Date', 'CustomSpiritual3', 'CustomSpiritual3Date', 'CustomSpiritual4',
    'CustomSpiritual4Text', 'CustomSpiritual5', 'CustomSpiritual5Text', 'CustomSpiritual6',
    'CustomSpiritual6Text', 'CustomSpiritual7', 'CustomSpiritual7Date', 'Notes',
    'UseForChairman', 'UseForAuxiliaryCounselor', 'UseForPrayers', 'UseForTreasuresTalk',
    'UseForTreasuresGems', 'UseForTreasuresBR', 'UseForApplyIC', 'UseForApplyRV',
    'UseForApplyBS', 'UseForApplyExplaining', 'UseForApplyStudentTalk', 'UseForApplyAssistant',
    'UseForLivingParts', 'UseForCBS', 'UseForCBSReader', 'UseForPublicTalksLocal',
    'UseForPublicTalksAway', 'PublicTalksCanGive', 'UseForWeekendChairman',
    'UseForWatchtowerReader', 'UseForCustomWeekendAssignment1', 'UseForCustomWeekendAssignment2',
    'UseForHospitality', 'UseForPublicWitnessing', 'UseForPublicWitnessingKeyPerson',
    'UseForConductFSGroups', 'UseForFSPrayers', 'UseForCustomFS', 'UseForDuty1', 'UseForDuty2',
    'UseForDuty3', 'UseForDuty4', 'UseForDuty5', 'UseForDuty6', 'UseForDuty7', 'UseForDuty8',
    'UseForDuty9', 'UseForMaintenance', 'UseForCleaningType1', 'UseForCleaningType2',
    'UseForCleaningType3', 'UseForCleaningType4', 'UseForGardenCareType1', 'UseForGardenCareType2',
  ];

  const REPORT_COLUMNS = ['Date', 'FirstName', 'LastName', 'SharedInMinistry', 'BibleStudies', 'AP', 'Hours', 'Credit', 'Remarks'];

  const EMERGENCY_COLUMNS = [
    'PublisherID', 'PublisherFirstName', 'PublisherLastName', 'ID', 'CongregationPersonID',
    'Order', 'Name', 'Email', 'Mobile', 'Phone', 'Relationship', 'Notes',
  ];

  const USE_FOR_FLAGS = PERSON_COLUMNS.filter(name => name.startsWith('UseFor'));

  function yn(value) { return value ? 'True' : 'False'; }

  function nwsDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return match ? `${match[1]}/${match[2]}/${match[3]}` : '';
  }

  function nwsPhone(raw) {
    if (!raw) return '';
    let digits = String(raw).replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
    if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
    if (digits.length === 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return String(raw).trim();
  }

  function nwsAddress(pub) {
    const region = [pub.state, pub.postalcode].filter(Boolean).join(' ');
    const cityLine = [pub.city, region].filter(Boolean).join(', ');
    return [pub.address1, cityLine].filter(Boolean).join(', ');
  }

  function privilegeCode(pub) {
    if (pub.appt === 'Elder') return 'ELD';
    if (pub.appt === 'MS') return 'MS';
    if (pub.status === 'Unbaptized Publisher') return 'UBP';
    if (!pub.status && !pub.appt) return '';
    return 'PUB';
  }

  function pioneerCode(pub) {
    if (pub.status === 'Regular Pioneer') return 'RP';
    if (pub.status === 'Special Pioneer') return 'SP';
    if (pub.status === 'Auxiliary Pioneer' || pub.status === 'Continuous Auxiliary Pioneer') return 'AP';
    return 'No';
  }

  function assignmentFlags(pub) {
    const text = (pub.assignments || []).join('\n');
    const has = pattern => pattern.test(text);
    const flags = {};
    for (const name of USE_FOR_FLAGS) flags[name] = 'False';
    if (has(/initial call/i)) flags.UseForApplyIC = 'True';
    if (has(/return visit/i)) flags.UseForApplyRV = 'True';
    if (has(/bible study/i)) flags.UseForApplyBS = 'True';
    if (has(/\bassistant\b/i)) flags.UseForApplyAssistant = 'True';
    if (has(/public witnessing/i)) flags.UseForPublicWitnessing = 'True';
    if (has(/hospitality/i)) flags.UseForHospitality = 'True';
    if (has(/treasures talk/i)) flags.UseForTreasuresTalk = 'True';
    return flags;
  }

  function csvEscape(value) {
    const text = value == null ? '' : String(value);
    if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  }

  function toCsv(columns, records) {
    const lines = [columns.join(',')];
    for (const record of records) {
      lines.push(columns.map(column => csvEscape(record[column])).join(','));
    }
    return `\uFEFF${lines.join('\r\n')}\r\n`;
  }

  function importPeople(model) {
    const people = [];
    for (const pub of model.publishers || []) {
      people.push(pub);
      for (const member of pub.familyMembers || []) {
        if (!member.include) continue;
        people.push({
          firstname: member.firstname,
          middlename: member.middlename,
          lastname: member.lastname,
          suffix: member.suffix,
          sex: member.sex,
          birth: member.birth,
          baptism: '',
          anointed: false,
          status: member.status || '',
          appt: '',
          email: member.email,
          cellphone: member.cellphone,
          homephone: member.homephone,
          otherphone: member.otherphone,
          address1: pub.address1,
          city: pub.city,
          state: pub.state,
          postalcode: pub.postalcode,
          comments: 'Included from believing family members on the NWS person sheet.',
          group: pub.group,
          activity: '',
          clm: '',
          assignments: [],
          emergencyContacts: [],
          reports: [],
        });
      }
    }
    return people;
  }

  function personRecord(pub) {
    const record = {};
    for (const column of PERSON_COLUMNS) record[column] = '';
    const flags = assignmentFlags(pub);
    Object.assign(record, flags);
    record.FirstName = pub.firstname || '';
    record.MiddleName = pub.middlename || '';
    record.LastName = pub.lastname || '';
    record.DisplayName = [pub.firstname, pub.lastname].filter(Boolean).join(' ');
    record.PhoneHome = nwsPhone(pub.homephone);
    record.PhoneMobile = nwsPhone(pub.cellphone);
    record.PhoneWork = nwsPhone(pub.otherphone);
    record.Address = nwsAddress(pub);
    record.Email = pub.email || '';
    record.Gender = pub.sex || '';
    record.DOB = nwsDate(pub.birth);
    record.DateOfBaptism = nwsDate(pub.baptism);
    record.FamilyHead = 'False';
    record.GroupName = pub.group || '';
    record.GroupResponsibility = 'None';
    record.CLMStudent = /^yes/i.test(pub.clm || '') ? 'True' : 'False';
    record.AllowedHall = '1';
    record.Anointed = yn(pub.anointed);
    record.ElderlyInfirm = 'False';
    record.Child = 'False';
    record.Blind = 'False';
    record.Deaf = 'False';
    record.Incarcerated = 'False';
    record.DisableNWPAppAccess = 'False';
    record.RemovePersonalInformationFromApp = 'False';
    record.Moved = 'False';
    record.Privilege = privilegeCode(pub);
    record.Active = /inactive/i.test(pub.activity || '') ? 'False' : 'True';
    record.Regular = /irregular/i.test(pub.activity || '') ? 'False' : 'True';
    record.PioneerStatus = pioneerCode(pub);
    record.Removed = 'False';
    record.CustomSpiritual1 = 'False';
    record.CustomSpiritual2 = 'False';
    record.CustomSpiritual3 = 'False';
    record.CustomSpiritual4 = 'False';
    record.CustomSpiritual5 = 'False';
    record.CustomSpiritual6 = 'False';
    record.CustomSpiritual7 = 'False';
    record.Notes = pub.comments || '';
    return record;
  }

  function reportRecords(pub) {
    const rows = (pub.reports || []).filter(report => report.include !== false);
    rows.sort((a, b) => (b.year - a.year) || (b.month - a.month));
    return rows.map(report => {
      const hoursBlank = report.hours == null || report.hours === '' || report.hoursBlank;
      const studiesBlank = report.studies == null || report.studies === '';
      return {
        Date: `${report.year}-${String(report.month).padStart(2, '0')}`,
        FirstName: pub.firstname || '',
        LastName: pub.lastname || '',
        SharedInMinistry: 'True',
        BibleStudies: studiesBlank ? '' : String(report.studies),
        AP: report.pioneer === 'Auxiliary' ? 'True' : 'False',
        Hours: hoursBlank ? '' : String(report.hours),
        Credit: '',
        Remarks: report.remarks || '',
      };
    });
  }

  function emergencyRecords(pub) {
    return (pub.emergencyContacts || []).filter(contact => contact.name && String(contact.name).trim()).map((contact, index) => ({
      PublisherID: '',
      PublisherFirstName: pub.firstname || '',
      PublisherLastName: pub.lastname || '',
      ID: '',
      CongregationPersonID: '0',
      Order: String(index),
      Name: String(contact.name).trim(),
      Email: contact.email || '',
      Mobile: nwsPhone(contact.cellphone),
      Phone: nwsPhone(contact.homephone || contact.otherphone),
      Relationship: '',
      Notes: '',
    }));
  }

  function buildNwsCsvs(model) {
    const people = importPeople(model);
    return {
      persons: toCsv(PERSON_COLUMNS, people.map(personRecord)),
      reports: toCsv(REPORT_COLUMNS, people.flatMap(reportRecords)),
      emergency: toCsv(EMERGENCY_COLUMNS, people.flatMap(emergencyRecords)),
    };
  }

  // Hourglass imports a file whose name ends in .NWScheduler. That file is a zip
  // of the three transfer documents NW Scheduler writes, using the same field
  // names as its CSV export. Empty fields are left out. False stays false so a
  // flag such as Regular is not treated as missing.
  function transferValue(value) {
    if (value === 'True') return true;
    if (value === 'False') return false;
    return value;
  }

  function compactRecord(record) {
    const obj = {};
    Object.keys(record).forEach(key => {
      const value = record[key];
      if (value === '' || value == null) return;
      obj[key] = transferValue(value);
    });
    return obj;
  }

  function buildNwsTransfer(model) {
    const people = importPeople(model);
    return {
      persons: people.map(person => compactRecord(personRecord(person))),
      reports: people.flatMap(person => reportRecords(person).map(compactRecord)),
      emergency: people.flatMap(person => emergencyRecords(person).map(compactRecord)),
    };
  }

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let crc = n;
      for (let k = 0; k < 8; k++) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
      table[n] = crc >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zipStore(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    entries.forEach(entry => {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.bytes;
      const crc = crc32(data);
      const local = new Uint8Array(30 + nameBytes.length);
      const view = new DataView(local.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(8, 0, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, data.length, true);
      view.setUint32(22, data.length, true);
      view.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);

      const central = new Uint8Array(46 + nameBytes.length);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint32(42, offset, true);
      central.set(nameBytes, 46);

      localParts.push(local, data);
      centralParts.push(central);
      offset += local.length + data.length;
    });
    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, offset, true);
    const out = new Uint8Array(offset + centralSize + end.length);
    let pos = 0;
    localParts.concat(centralParts, [end]).forEach(part => {
      out.set(part, pos);
      pos += part.length;
    });
    return out;
  }

  function buildNwScheduler(model) {
    const transfer = buildNwsTransfer(model);
    const encoder = new TextEncoder();
    const files = [
      ['TransferPerson.json', transfer.persons],
      ['TransferPublisherReports.json', transfer.reports],
      ['TransferEmergencyContacts.json', transfer.emergency],
    ];
    return zipStore(files.map(([name, value]) => ({
      name,
      bytes: encoder.encode(JSON.stringify(value)),
    })));
  }

  return {
    parseNwsPages,
    normalizeItems,
    reviewNotes,
    buildHourglassJson,
    buildNwsCsvs,
    buildNwsTransfer,
    buildNwScheduler,
    formatPhone,
    splitName,
    monthLabel,
    PERSON_COLUMNS,
    REPORT_COLUMNS,
    EMERGENCY_COLUMNS,
    PRIVILEGE_KEYS,
  };
});
