// Minimal in-memory stand-ins for the Apps Script services this project uses,
// so the server code can run under Node for tests and the local preview.
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

class MockRange {
  constructor(sheet, row, col, numRows, numCols) {
    Object.assign(this, { sheet, row, col, numRows, numCols });
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const src = this.sheet.data[this.row - 1 + r] || [];
      const line = [];
      for (let c = 0; c < this.numCols; c++) {
        const v = src[this.col - 1 + c];
        line.push(v === undefined ? '' : v);
      }
      out.push(line);
    }
    return out;
  }
  setValues(values) {
    values.forEach((line, r) => {
      const idx = this.row - 1 + r;
      while (this.sheet.data.length <= idx) this.sheet.data.push([]);
      line.forEach((v, c) => { this.sheet.data[idx][this.col - 1 + c] = this.sheet.coerce(v); });
    });
    return this;
  }
  setFontWeight() { return this; }
}

class MockSheet {
  constructor(name) { this.name = name; this.data = []; }
  getName() { return this.name; }
  // Behave like Sheets: a leading apostrophe forces text and is not stored;
  // yyyy-MM-dd strings become Date objects.
  coerce(v) {
    if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const [y, m, d] = v.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    return v;
  }
  getLastRow() { return this.data.length; }
  getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); }
  getDataRange() { return new MockRange(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
  getRange(row, col, numRows = 1, numCols = 1) { return new MockRange(this, row, col, numRows, numCols); }
  appendRow(values) { this.data.push(values.map((v) => this.coerce(v))); return this; }
  deleteRow(n) { this.data.splice(n - 1, 1); return this; }
  setFrozenRows() { return this; }
}

class MockSpreadsheet {
  constructor() { this.sheets = [new MockSheet('Sheet1')]; this.id = 'mock-ss'; }
  getId() { return this.id; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  getSheets() { return this.sheets.slice(); }
  insertSheet(n) { const s = new MockSheet(n); this.sheets.push(s); return s; }
  deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
}

function pad(n) { return String(n).padStart(2, '0'); }

function createGas({ user = 'staff@example.org', today } = {}) {
  const ss = new MockSpreadsheet();
  const props = {};
  const fixedNow = today ? new Date(today + 'T12:00:00') : null;
  const RealDate = Date;
  const ctx = {
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      openById: () => ss,
      create: () => ss,
      getUi: () => ({ createMenu: () => ({ addItem() { return this; }, addToUi() {} }) })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); },
        deleteProperty: (k) => { delete props[k]; }
      })
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => ctx.__user }),
      getScriptTimeZone: () => 'America/Los_Angeles'
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, _tz, fmt) => {
        if (fmt !== 'yyyy-MM-dd') throw new Error('mock formatDate only supports yyyy-MM-dd');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      }
    },
    HtmlService: {}
  };
  ctx.__user = user;
  // Freeze "today" for deterministic tests without touching real Date math.
  ctx.Date = fixedNow
    ? class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fixedNow.getTime()); } static now() { return fixedNow.getTime(); } static [Symbol.hasInstance](x) { return x instanceof RealDate; } }
    : RealDate;
  vm.createContext(ctx);
  const src = path.join(__dirname, '..', 'src');
  ['Schema.gs', 'Db.gs', 'Code.gs', 'Api.gs', 'Grants.gs'].forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(src, f), 'utf8'), ctx, { filename: f });
  });
  // Top-level const/function declarations aren't context properties; expose them.
  const names = vm.runInContext(
    '({getBootstrap,saveDonor,deleteDonor,saveDonation,deleteDonation,markAcknowledged,saveFund,getSummary,exportCsv,setup,loadSampleData,loadSampleGrants,summarize_,saveGrant,deleteGrant,saveDeadline,setDeadlineDone,deleteDeadline,SCHEMA})',
    ctx
  );
  // Round-trip arguments and results through JSON, like google.script.run does.
  // A stray Date would come back as a timestamp string and fail the date asserts.
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const api = {};
  Object.keys(names).forEach((k) => {
    const v = names[k];
    api[k] = typeof v === 'function' ? (...args) => clone(v(...args.map(clone))) : clone(v);
  });
  return { ...api, ss, props, setUser: (u) => { ctx.__user = u; } };
}

module.exports = { createGas };
