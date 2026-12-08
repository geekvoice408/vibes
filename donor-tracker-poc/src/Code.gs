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
    .addItem('Load sample grants', 'loadSampleGrants')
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

  ensureTabs_(ss);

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

/**
 * Creates any missing tabs and appends any missing header columns, so a Sheet
 * set up with an older version picks up new features (like Grants) on its own.
 * Returns true if anything changed.
 */
function ensureTabs_(ss) {
  let changed = false;
  Object.keys(SCHEMA).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) { sheet = ss.insertSheet(name); changed = true; }
    const cols = SCHEMA[name];
    const existing = sheet.getLastColumn() > 0
      ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String)
      : [];
    if (existing.filter(String).length === 0) {
      sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
      changed = true;
    } else {
      // Columns are positional; only allow appending new ones.
      cols.forEach(function (c, i) {
        if (existing[i] && existing[i] !== c) {
          throw new Error('Tab "' + name + '" column ' + (i + 1) + ' is "' + existing[i] + '", expected "' + c + '". Fix the header row and re-run setup.');
        }
      });
      // Header length ignores blank trailing cells (data rows may be wider).
      let headerLen = existing.length;
      while (headerLen > 0 && !existing[headerLen - 1]) headerLen--;
      if (headerLen < cols.length) {
        sheet.getRange(1, headerLen + 1, 1, cols.length - headerLen)
          .setValues([cols.slice(headerLen)]);
        changed = true;
      }
    }
    if (changed) {
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, cols.length).setFontWeight('bold');
    }
  });

  return changed;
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
    const grants = addSampleGrants_();
    return { donors: donors.length, donations: gifts.length, grants: grants };
  });
}

/**
 * Adds fictional grants on top of the sample donors. Safe to run on a Sheet
 * that already has the original sample data: it reuses those funders, links
 * their existing grant payments, and skips grants that are already there.
 */
function loadSampleGrants() {
  return withLock_(addSampleGrants_);
}

function addSampleGrants_() {
  const today = today_();
  const year = Number(today.slice(0, 4));
  const donors = readTable_('Donors');
  const funder = function (org, type, email, city, state) {
    const found = donors.filter(function (d) { return d.organization === org; })[0];
    if (found) return found;
    const rec = { id: newId_('dnr'), organization: org, donorType: type, email: email, city: city, state: state, preferredContact: 'Email', createdAt: nowIso_(), updatedAt: nowIso_() };
    insertRecord_('Donors', rec);
    donors.push(rec);
    return rec;
  };
  const tribe = funder('Example Tribal Nation', 'Tribal Nation', 'grants@example.gov', 'Reno', 'NV');
  const nwcf = funder('Northwest Community Foundation', 'Foundation', 'programs@example.org', 'Portland', 'OR');
  const family = funder('Sample Family Foundation', 'Foundation', 'info@example.com', 'Spokane', 'WA');
  const state = funder('Example State Arts Commission', 'Government', 'grants@example.wa.gov', 'Olympia', 'WA');

  const existingTitles = readTable_('Grants').map(function (g) { return g.title; });
  const specs = [
    { f: tribe, title: year + ' Community Gardens', fund: 'Food Sovereignty', status: 'Active', req: 30000, award: 25000,
      submitted: (year - 1) + '-11-15', decision: year + '-02-01', start: year + '-03-01', end: year + '-12-31',
      deadlines: [['Interim report', year + '-07-15', true], ['Final report', addDays_(today, 40), false]] },
    { f: nwcf, title: 'Language Nest Expansion', fund: 'Language Revitalization', status: 'Awarded', req: 15000, award: 15000,
      submitted: year + '-05-01', decision: year + '-08-20', start: year + '-09-01', end: (year + 1) + '-08-31',
      deadlines: [['Interim report', addDays_(today, 18), false], ['Final report', (year + 1) + '-09-30', false]] },
    { f: family, title: 'Elders Winter Meals', fund: 'Elders Program', status: 'Submitted', req: 8000, award: 0,
      submitted: addDays_(today, -20), deadlines: [] },
    { f: state, title: 'Youth Beadwork & Regalia Workshops', fund: 'Youth & Scholarships', status: 'Writing', req: 12000, award: 0,
      due: addDays_(today, 9), deadlines: [] },
    { f: family, title: (year - 1) + ' Scholarship Match', fund: 'Youth & Scholarships', status: 'Declined', req: 5000, award: 0,
      submitted: (year - 1) + '-09-01', decision: year + '-01-10', deadlines: [] }
  ];
  let added = 0;
  specs.forEach(function (s) {
    if (existingTitles.indexOf(s.title) >= 0) return;
    const g = {
      id: newId_('grt'), funderId: s.f.id, title: s.title, fund: s.fund, status: s.status,
      amountRequested: s.req, amountAwarded: s.award, applicationDue: s.due || '',
      submittedDate: s.submitted || '', decisionDate: s.decision || '', startDate: s.start || '', endDate: s.end || '',
      funderContact: '', restrictions: '', notes: '', createdAt: nowIso_(), updatedAt: nowIso_()
    };
    insertRecord_('Grants', g);
    added++;
    const dl = s.deadlines.slice();
    if (s.due) dl.push(['Application', s.due, false]);
    dl.forEach(function (d) {
      insertRecord_('GrantDeadlines', { id: newId_('ddl'), grantId: g.id, kind: d[0], dueDate: d[1], done: d[2], doneDate: d[2] ? d[1] : '', notes: '' });
    });
    // Link this funder's unlinked grant payments for the same fund to the new grant.
    readTable_('Donations').filter(function (d) {
      return d.donorId === s.f.id && d.type === 'Grant' && d.fund === s.fund && !d.grantId;
    }).forEach(function (d) {
      d.grantId = g.id;
      updateRecord_('Donations', d.id, d);
    });
  });
  return added;
}
