/*
 * Loads pdf.js and exposes it as window.pdfjsLib.
 *
 * pdf.js now ships only as an ES module, so it cannot be a plain <script>.
 * This file is a module script served from this origin, which the CSP allows.
 * Pages wait for `pdfjsReady` before reading a PDF.
 */
import * as pdfjsLib from '/static/vendor/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/static/vendor/pdf.worker.min.mjs';
window.pdfjsLib = pdfjsLib;
window.dispatchEvent(new Event('pdfjs-ready'));
