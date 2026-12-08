/**
 * Entry points: web app, spreadsheet menu, and one-time setup.
 */

const APP_NAME = 'Donor Tracker';
const ALLOWED_USERS_KEY = 'ALLOWED_USERS';

function doGet() {
  assertAllowed_();
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Used by Index.html to pull in Styles.html and App.html. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(APP_NAME)
    .addItem('Set up / repair tabs', 'setup')
    .addItem('Load sample data', 'loadSampleData')
    .addToUi();
}

/**
 * Optional allowlist. Set Script Property ALLOWED_USERS to a comma-separated
 * list of emails to restrict who can open the app and call the API, on top of
 * the deployment's own access setting. Empty = rely on the deployment setting.
 */
function assertAllowed_() {
  const raw = PropertiesService.getScriptProperties().getProperty(ALLOWED_USERS_KEY);
  if (!raw) return;
  const allowed = raw.split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(String);
  const me = (Session.getActiveUser().getEmail() || '').toLowerCase();
  if (allowed.indexOf(me) < 0) {
    throw new Error('You do not have access to ' + APP_NAME + '. Ask an administrator to add ' + (me || 'your account') + '.');
  }
}

/**
 * Creates (or repairs) the Donors, Donations and Funds tabs. Safe to re-run:
 * it only adds missing tabs/headers and seeds funds when the Funds tab is empty.
 * Run from a script bound to a Sheet, or from a standalone script (it will
 * create a new spreadsheet and remember its ID).
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const savedId = props.getProperty(SPREADSHEET_ID_KEY);
  if (savedId) ss = SpreadsheetApp.openById(savedId);
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) ss = SpreadsheetApp.create(APP_NAME + ' Data');
  props.setProperty(SPREADSHEET_ID_KEY, ss.getId());

  Object.keys(SCHEMA).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    const cols = SCHEMA[name];
    const existing = sheet.getLastColumn() > 0
      ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String)
      : [];
    if (existing.filter(String).length === 0) {
      sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
    } else {
      // Columns are positional; only allow appending new ones.
      cols.forEach(function (c, i) {
        if (existing[i] && existing[i] !== c) {
          throw new Error('Tab "' + name + '" column ' + (i + 1) + ' is "' + existing[i] + '", expected "' + c + '". Fix the header row and re-run setup.');
        }
      });
      if (existing.length < cols.length) {
        sheet.getRange(1, existing.length + 1, 1, cols.length - existing.length)
          .setValues([cols.slice(existing.length)]);
      }
    }
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, cols.length).setFontWeight('bold');
  });

  // Remove the default empty "Sheet1" if we created everything else.
  const blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);

  if (readTable_('Funds').length === 0) {
    DEFAULT_FUNDS.forEach(function (f) {
      insertRecord_('Funds', { id: newId_('fnd'), name: f.name, description: f.description, goal: f.goal, active: true });
    });
  }
  return ss.getUrl();
}

/** Adds a handful of fictional donors and gifts so the dashboard has something to show. */
function loadSampleData() {
  return withLock_(function () {
    const year = Number(today_().slice(0, 4));
    const donors = [
      { firstName: 'Mary', lastName: 'Running Water', donorType: 'Individual', email: 'mary@example.org', city: 'Schurz', state: 'NV', tribalAffiliation: 'Walker River Paiute', preferredContact: 'Email' },
      { firstName: 'James', lastName: 'Thompson', donorType: 'Individual', email: 'jthompson@example.com', city: 'Seattle', state: 'WA', preferredContact: 'Mail' },
      { organization: 'Example Tribal Nation', donorType: 'Tribal Nation', email: 'grants@example.gov', city: 'Reno', state: 'NV', preferredContact: 'Email' },
      { organization: 'Northwest Community Foundation', donorType: 'Foundation', email: 'programs@example.org', city: 'Portland', state: 'OR', preferredContact: 'Email' },
      { firstName: 'Ana', lastName: 'Morales', donorType: 'Individual', email: 'ana@example.net', city: 'Tacoma', state: 'WA', anonymous: true }
    ].map(function (d) {
      const rec = Object.assign({ id: newId_('dnr'), createdAt: nowIso_(), updatedAt: nowIso_() }, d);
      insertRecord_('Donors', rec);
      return rec;
    });

    const gifts = [
      [0, year, '03-14', 250, 'Language Revitalization', 'Online', 'One-time gift', true],
      [0, year - 1, '11-02', 200, 'General Operating', 'Online', 'One-time gift', true],
      [1, year - 1, '12-20', 1000, 'Youth & Scholarships', 'Check', 'One-time gift', true],
      [2, year, '06-01', 25000, 'Food Sovereignty', 'ACH / Bank transfer', 'Grant', true],
      [3, year, '09-15', 10000, 'Language Revitalization', 'ACH / Bank transfer', 'Grant', false],
      [4, year, '10-30', 75, 'Elders Program', 'Card', 'Recurring', false],
      [4, year, '11-30', 75, 'Elders Program', 'Card', 'Recurring', false]
    ];
    gifts.forEach(function (g) {
      insertRecord_('Donations', {
        id: newId_('gft'), donorId: donors[g[0]].id, date: g[1] + '-' + g[2], amount: g[3],
        fund: g[4], method: g[5], type: g[6], acknowledged: g[7],
        acknowledgedAt: g[7] ? g[1] + '-' + g[2] : '', createdAt: nowIso_(), updatedAt: nowIso_()
      });
    });
    return { donors: donors.length, donations: gifts.length };
  });
}
