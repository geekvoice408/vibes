'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGas } = require('./gas-mock');

function fresh(opts) {
  const gas = createGas(Object.assign({ today: '2026-12-08' }, opts));
  gas.setup();
  return gas;
}

test('setup creates tabs, headers, and default funds, and is safe to re-run', () => {
  const gas = fresh();
  assert.deepEqual(gas.ss.getSheets().map((s) => s.getName()), ['Donors', 'Donations', 'Funds', 'Grants', 'GrantDeadlines']);
  assert.deepEqual(gas.ss.getSheetByName('Donors').data[0], gas.SCHEMA.Donors);
  const funds = gas.getBootstrap().funds;
  assert.equal(funds.length, 6);
  gas.setup();
  assert.equal(gas.getBootstrap().funds.length, 6, 're-running setup must not duplicate funds');
});

test('saveDonor validates and round-trips', () => {
  const gas = fresh();
  assert.throws(() => gas.saveDonor({}), /name or an organization/);
  assert.throws(() => gas.saveDonor({ firstName: 'A', email: 'nope' }), /email/);
  const d = gas.saveDonor({ firstName: ' Mary ', lastName: 'Running Water', tribalAffiliation: 'Walker River Paiute', anonymous: true });
  assert.match(d.id, /^dnr_/);
  const back = gas.getBootstrap().donors[0];
  assert.equal(back.firstName, 'Mary');
  assert.equal(back.tribalAffiliation, 'Walker River Paiute');
  assert.equal(back.anonymous, true);
  assert.equal(back.doNotContact, false);
  assert.equal(back.donorType, 'Individual');

  const updated = gas.saveDonor({ id: d.id, firstName: 'Mary', lastName: 'Running Water', city: 'Schurz' });
  assert.equal(updated.createdAt, back.createdAt);
  assert.equal(gas.getBootstrap().donors.length, 1);
  assert.equal(gas.getBootstrap().donors[0].city, 'Schurz');
});

test('formula-looking input is stored as text', () => {
  const gas = fresh();
  gas.saveDonor({ firstName: '=IMPORTXML("http://evil","//a")' });
  const row = gas.ss.getSheetByName('Donors').data[1];
  // The mock strips the leading apostrophe exactly like Sheets does, so the
  // cell holds the literal text and the app reads it back unchanged.
  assert.equal(gas.getBootstrap().donors[0].firstName, '=IMPORTXML("http://evil","//a")');
  assert.ok(row);
  const csv = gas.exportCsv('Donors');
  assert.match(csv, /"'=IMPORTXML\(""http:\/\/evil"",""\/\/a""\)"/);
});

test('saveDonation validates, rounds, and returns ISO dates', () => {
  const gas = fresh();
  const d = gas.saveDonor({ organization: 'Example Tribal Nation', donorType: 'Tribal Nation' });
  assert.throws(() => gas.saveDonation({ donorId: d.id, date: '2026-01-02', amount: 0 }), /more than zero/);
  assert.throws(() => gas.saveDonation({ donorId: 'nope', date: '2026-01-02', amount: 5 }), /Pick a donor/);
  assert.throws(() => gas.saveDonation({ donorId: d.id, date: '2026-01-02', amount: 5, type: 'In-kind' }), /Describe the in-kind/);
  const g = gas.saveDonation({ donorId: d.id, date: '2026-01-02', amount: '100.456', fund: 'Food Sovereignty', type: 'Grant' });
  const back = gas.getBootstrap().donations[0];
  assert.equal(back.id, g.id);
  assert.equal(back.date, '2026-01-02', 'Sheets turns dates into Date objects; the API must hand back strings');
  assert.equal(back.amount, 100.46);
  assert.equal(back.acknowledged, false);
});

test('deleteDonor refuses when gifts exist', () => {
  const gas = fresh();
  const d = gas.saveDonor({ firstName: 'Ana' });
  const g = gas.saveDonation({ donorId: d.id, date: '2026-05-01', amount: 20 });
  assert.throws(() => gas.deleteDonor(d.id), /1 recorded gift/);
  gas.deleteDonation(g.id);
  gas.deleteDonor(d.id);
  assert.equal(gas.getBootstrap().donors.length, 0);
});

test('markAcknowledged stamps today and skips already-thanked gifts', () => {
  const gas = fresh();
  const d = gas.saveDonor({ firstName: 'Ana' });
  const a = gas.saveDonation({ donorId: d.id, date: '2026-05-01', amount: 20 });
  const b = gas.saveDonation({ donorId: d.id, date: '2026-06-01', amount: 20, acknowledged: true });
  const res = gas.markAcknowledged([a.id, b.id]);
  assert.equal(res.length, 1);
  const byId = Object.fromEntries(gas.getBootstrap().donations.map((g) => [g.id, g]));
  assert.equal(byId[a.id].acknowledgedAt, '2026-12-08');
  assert.equal(byId[b.id].acknowledged, true);
});

test('renaming a fund carries its gifts along', () => {
  const gas = fresh();
  const fund = gas.getBootstrap().funds.find((f) => f.name === 'Elders Program');
  const d = gas.saveDonor({ firstName: 'Ana' });
  gas.saveDonation({ donorId: d.id, date: '2026-05-01', amount: 20, fund: 'Elders Program' });
  assert.throws(() => gas.saveFund({ id: fund.id, name: 'general operating' }), /already exists/);
  gas.saveFund({ id: fund.id, name: 'Elders & Families', goal: 5000 });
  const data = gas.getBootstrap();
  assert.equal(data.donations[0].fund, 'Elders & Families');
  assert.equal(data.funds.find((f) => f.id === fund.id).goal, 5000);
});

test('summary: totals, retention, new donors, LYBUNT, by fund/type/month', () => {
  const gas = fresh();
  gas.loadSampleData();
  const s = gas.getSummary(2026);
  // 2026 sample gifts: 250 + 25000 + 10000 + 75 + 75
  assert.equal(s.total, 35400);
  assert.equal(s.giftCount, 5);
  assert.equal(s.donorCount, 4);
  assert.equal(s.lastYearTotal, 1200);
  // 2025 donors: Mary, James. Mary gave again → 50% retained; James is lapsed.
  assert.equal(s.retentionRate, 50);
  assert.deepEqual(s.lapsed.map((x) => x.name), ['James Thompson']);
  assert.equal(s.newDonors, 3);
  assert.equal(s.byFund[0].fund, 'Food Sovereignty');
  assert.equal(s.byDonorType[0].type, 'Tribal Nation');
  assert.equal(s.byMonth[5], 25000);
  assert.equal(s.byMonth[10], 75);
  assert.equal(s.topDonors[0].name, 'Example Tribal Nation');
  assert.equal(s.unacknowledged, 3);
});

test('ALLOWED_USERS restricts every API call', () => {
  const gas = fresh();
  gas.props.ALLOWED_USERS = 'director@example.org, Staff@Example.org';
  assert.doesNotThrow(() => gas.getBootstrap());
  gas.setUser('someone@else.com');
  assert.throws(() => gas.getBootstrap(), /do not have access/);
  assert.throws(() => gas.saveDonor({ firstName: 'x' }), /do not have access/);
  assert.throws(() => gas.exportCsv('Donors'), /do not have access/);
});
