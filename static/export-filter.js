/*
 * Rules for what goes into an Hourglass transfer file, kept free of any
 * page code so they can be unit tested (see tests/test_export_filter.py).
 *
 * The uploaded file is untrusted and holds the whole congregation. The
 * transfer file must hold only the publishers the user selected.
 */
const ExportFilter = (() => {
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

  // Only these fields are copied from each publisher. Anything else in the
  // file (including fields added by future Hourglass versions) is left behind.
  const PUBLISHER_FIELDS = [
    'id', 'uuid', 'firstname', 'lastname', 'middlename', 'suffix', 'sex',
    'birth', 'baptism', 'pioneerid', 'appt', 'email', 'cellphone', 'homephone',
    'otherphone', 'address_id', 'congregations_id', 'status', 'anointed',
  ];

  // Congregation details that identify the congregation but not any person.
  const CONGREGATION_FIELDS = ['id', 'number', 'name', 'locale'];

  function pick(source, fields) {
    const out = {};
    for (const f of fields) {
      if (source && Object.prototype.hasOwnProperty.call(source, f)) out[f] = source[f];
    }
    return out;
  }

  function sanitizePublisher(pub, options) {
    const out = pick(pub, PUBLISHER_FIELDS);
    out.comments = options && options.includeComments ? (pub.comments ?? null) : null;
    out.emergencycontacts = Array.isArray(pub.emergencycontacts) ? pub.emergencycontacts : [];
    // Tags and permission groups only mean something inside the old congregation.
    out.tags = [];
    out.permissionusergroups = [];
    return out;
  }

  function buildEmptyPrivileges() {
    const p = {};
    for (const k of PRIVILEGE_KEYS) p[k] = [];
    return p;
  }

  // Build the transfer file from the selected publishers only. Nothing about
  // anyone else is copied, and congregation-wide lists are left empty.
  function filterExport(data, idSet, options) {
    const pubs = data.publishers
      .filter(p => idSet.has(p.id))
      .map(p => sanitizePublisher(p, options));

    const neededAddrIds = new Set(pubs.map(p => p.address_id).filter(id => id != null));
    const addresses = Array.isArray(data.addresses)
      ? data.addresses.filter(a => neededAddrIds.has(a.id))
      : [];

    const reports = (Array.isArray(data.reports) ? data.reports : []).filter(r => idSet.has(r.user?.id));

    let privileges;
    if (data.privileges) {
      privileges = {};
      for (const k of PRIVILEGE_KEYS) {
        privileges[k] = (data.privileges[k] || []).filter(pid => idSet.has(pid));
      }
    } else {
      privileges = buildEmptyPrivileges();
    }

    return {
      congregation: pick(data.congregation, CONGREGATION_FIELDS),
      publishers: pubs,
      addresses: addresses,
      fsGroups: [],
      attendance: { attendance: [], attendanceGroups: [] },
      reports: reports,
      notPublishers: [],
      monthlyTotals: [],
      privileges: privileges,
      territories: [],
      territoryRecords: [],
    };
  }

  // Everything in the uploaded file is untrusted. Publisher ids are used as keys
  // and compared with ===, so they must be plain whole numbers. Rejecting
  // anything else up front keeps odd values out of the page and the export.
  function validateExportFile(data) {
    const seen = new Set();
    for (const p of data.publishers) {
      if (p === null || typeof p !== 'object' || !Number.isSafeInteger(p.id) || p.id < 0) {
        throw new Error('Every publisher must have a whole-number id. This does not look like an Hourglass export.');
      }
      if (seen.has(p.id)) {
        throw new Error('Two publishers share the same id (' + p.id + '). This does not look like an Hourglass export.');
      }
      seen.add(p.id);
    }
    for (const r of data.reports || []) {
      const uid = r && r.user ? r.user.id : undefined;
      if (uid !== undefined && uid !== null && !Number.isSafeInteger(uid)) {
        throw new Error('A report has an invalid publisher id. This does not look like an Hourglass export.');
      }
    }
  }

  return { filterExport, validateExportFile, PRIVILEGE_KEYS, PUBLISHER_FIELDS, CONGREGATION_FIELDS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ExportFilter;
