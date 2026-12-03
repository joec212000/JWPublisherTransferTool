/*
 * Size and sanity limits for files the user gives the tool.
 *
 * Everything runs in the visitor's own browser, so these limits do not protect
 * a server. They stop a huge or wrong file from freezing or crashing the tab,
 * and they turn "nothing happened" into a message that says what to do.
 *
 * Real files are far below these numbers: an Hourglass export is a few MB and
 * an NW Scheduler printout is well under 1 MB.
 *
 * No page code in here, so it can be unit tested (tests/limits.test.js).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Limits = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MB = 1024 * 1024;

  const LIMITS = {
    jsonMaxBytes: 25 * MB,
    jsonMaxPublishers: 5000,
    jsonMaxRecords: 200000, // reports and addresses, each list on its own
    pdfMaxFileBytes: 25 * MB,
    pdfMaxTotalBytes: 150 * MB,
    pdfMaxFiles: 40,
    pdfMaxPagesPerFile: 300,
    pdfMaxPagesTotal: 1000,
    pdfReadTimeoutMs: 60000,
  };

  function formatBytes(bytes) {
    if (bytes >= MB) return `${Math.round((bytes / MB) * 10) / 10} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} bytes`;
  }

  // ---- Hourglass JSON ----

  function checkJsonFile(file) {
    if (!file) return 'No file was chosen.';
    if (!/\.json$/i.test(file.name || '')) {
      return `${file.name || 'That file'} is not a JSON file. Choose the .json file exported from Hourglass.`;
    }
    if (!file.size) return `${file.name} is empty. Export the file from Hourglass again.`;
    if (file.size > LIMITS.jsonMaxBytes) {
      return `${file.name} is ${formatBytes(file.size)}, which is larger than the ${formatBytes(LIMITS.jsonMaxBytes)} this tool will open. ` +
        'A normal Hourglass export is a few MB. Make sure this is the export file and not something else.';
    }
    return '';
  }

  function checkJsonText(text) {
    const start = String(text || '').trimStart().charAt(0);
    if (start !== '{') return 'The file is not JSON. An Hourglass export starts with a "{".';
    return '';
  }

  // Counts, not content: the content is checked by ExportFilter.validateExportFile.
  function checkJsonShape(data) {
    const lists = ['publishers', 'reports', 'addresses'];
    for (const key of lists) {
      const list = data && data[key];
      if (!Array.isArray(list)) continue;
      const max = key === 'publishers' ? LIMITS.jsonMaxPublishers : LIMITS.jsonMaxRecords;
      if (list.length > max) {
        return `The file lists ${list.length.toLocaleString('en-US')} ${key}, more than the ${max.toLocaleString('en-US')} this tool will open. ` +
          'Make sure this is a normal Hourglass export.';
      }
    }
    return '';
  }

  // ---- NW Scheduler PDFs ----

  function looksLikePdf(bytes) {
    // Every PDF starts with "%PDF-" (some put a little junk before it).
    const head = String.fromCharCode(...Array.from(bytes.subarray(0, 1024)));
    return head.indexOf('%PDF-') !== -1;
  }

  /**
   * Decide which newly chosen PDFs can join the queue.
   * `queued` and `incoming` are arrays of { name, size }.
   * Returns { accepted: [...], problems: [string, ...] }. Files that are already
   * queued (same name and size) are ignored without a message.
   */
  function checkPdfQueue(queued, incoming) {
    const accepted = [];
    const problems = [];
    let count = queued.length;
    let total = queued.reduce((sum, file) => sum + (file.size || 0), 0);
    const notPdf = [];
    const tooBig = [];
    const empty = [];
    let overCount = 0;
    let overTotal = 0;

    for (const file of incoming) {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { notPdf.push(file.name); continue; }
      if ([...queued, ...accepted].some(other => other.name === file.name && other.size === file.size)) continue;
      if (!file.size) { empty.push(file.name); continue; }
      if (file.size > LIMITS.pdfMaxFileBytes) { tooBig.push(`${file.name} (${formatBytes(file.size)})`); continue; }
      if (count >= LIMITS.pdfMaxFiles) { overCount += 1; continue; }
      if (total + file.size > LIMITS.pdfMaxTotalBytes) { overTotal += 1; continue; }
      accepted.push(file);
      count += 1;
      total += file.size;
    }

    if (notPdf.length) problems.push(`Only PDF files can be read. Skipped: ${notPdf.join(', ')}.`);
    if (empty.length) problems.push(`Empty file${empty.length === 1 ? '' : 's'} skipped: ${empty.join(', ')}.`);
    if (tooBig.length) {
      problems.push(
        `Too large (the limit is ${formatBytes(LIMITS.pdfMaxFileBytes)} per file): ${tooBig.join(', ')}. ` +
        'NW Scheduler printouts are normally well under 1 MB, so this may be a different file.'
      );
    }
    if (overCount) {
      problems.push(`Only ${LIMITS.pdfMaxFiles} PDFs can be read at once. ${overCount} more ${overCount === 1 ? 'was' : 'were'} skipped. Do the rest in a second batch.`);
    }
    if (overTotal) {
      problems.push(`The PDFs together are over ${formatBytes(LIMITS.pdfMaxTotalBytes)}. ${overTotal} ${overTotal === 1 ? 'file was' : 'files were'} skipped. Do the rest in a second batch.`);
    }
    return { accepted, problems };
  }

  /** Plain-language reason for a PDF that pdf.js could not open. */
  function explainPdfError(error) {
    const name = (error && error.name) || '';
    const message = (error && error.message) || '';
    if (name === 'PasswordException') return 'it is password protected.';
    if (name === 'InvalidPDFException') return 'it is damaged or is not really a PDF.';
    if (name === 'MissingPDFException') return 'the file could not be found. Add it again.';
    if (name === 'TooManyPages') return message;
    if (name === 'ReadTimeout') return message;
    return 'it could not be read' + (message ? ` (${message})` : '') + '.';
  }

  return { LIMITS, formatBytes, checkJsonFile, checkJsonText, checkJsonShape, looksLikePdf, checkPdfQueue, explainPdfError };
});
