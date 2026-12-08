/**
 * Tiny table layer over Google Sheets. Rows are plain objects keyed by the
 * header row. Every value leaving this file is JSON-safe (no Date objects),
 * because google.script.run cannot return Dates to the browser.
 */

const SPREADSHEET_ID_KEY = 'SPREADSHEET_ID';

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_KEY);
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('No spreadsheet configured. Run setup() from the Apps Script editor first.');
  return active;
}

function getSheet_(name) {
  const sheet = getSpreadsheet_().getSheetByName(name);
  if (!sheet) throw new Error('Missing "' + name + '" tab. Run setup() first.');
  return sheet;
}

function tz_() {
  return Session.getScriptTimeZone() || 'America/Los_Angeles';
}

function today_() {
  return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
}

function nowIso_() {
  return new Date().toISOString();
}

function newId_(prefix) {
  return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

/** Cell value -> JS value for the given column. */
function fromCell_(col, v) {
  if (v instanceof Date) {
    return DATE_COLS.indexOf(col) >= 0
      ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd')
      : v.toISOString();
  }
  if (BOOL_COLS.indexOf(col) >= 0) return v === true || String(v).toUpperCase() === 'TRUE';
  if (NUM_COLS.indexOf(col) >= 0) return v === '' || v === null ? 0 : Number(v);
  return v === null || v === undefined ? '' : String(v);
}

/**
 * JS value -> cell value. Strings that a spreadsheet would treat as a formula
 * are prefixed with an apostrophe so a donor named "=IMPORTXML(...)" stays text.
 */
function toCell_(col, v) {
  if (v === undefined || v === null) return '';
  if (BOOL_COLS.indexOf(col) >= 0) return v === true || String(v).toUpperCase() === 'TRUE';
  if (NUM_COLS.indexOf(col) >= 0) return v === '' ? '' : Number(v);
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function readTable_(name) {
  const sheet = getSheet_(name);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (!row[0]) continue; // skip blank rows
    const obj = {};
    headers.forEach(function (h, i) { if (h) obj[h] = fromCell_(h, row[i]); });
    rows.push(obj);
  }
  return rows;
}

function rowFor_(name, obj) {
  return SCHEMA[name].map(function (col) { return toCell_(col, obj[col]); });
}

/** Returns the 1-based sheet row number holding `id`, or -1. */
function findRow_(sheet, id) {
  const last = sheet.getLastRow();
  if (last < 2) return -1;
  const ids = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function insertRecord_(name, obj) {
  const sheet = getSheet_(name);
  sheet.appendRow(rowFor_(name, obj));
  return obj;
}

function updateRecord_(name, id, obj) {
  const sheet = getSheet_(name);
  const rowNum = findRow_(sheet, id);
  if (rowNum < 0) throw new Error(name + ' record not found: ' + id);
  sheet.getRange(rowNum, 1, 1, SCHEMA[name].length).setValues([rowFor_(name, obj)]);
  return obj;
}

function deleteRecord_(name, id) {
  const sheet = getSheet_(name);
  const rowNum = findRow_(sheet, id);
  if (rowNum < 0) throw new Error(name + ' record not found: ' + id);
  sheet.deleteRow(rowNum);
}

function getRecord_(name, id) {
  return readTable_(name).filter(function (r) { return r.id === id; })[0] || null;
}

/** Serialize writes so two volunteers saving at once can't clobber rows. */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}
