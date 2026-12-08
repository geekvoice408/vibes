'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGas } = require('./gas-mock');

function fresh() {
  const gas = createGas({ today: '2026-12-08' });
  gas.setup();
  return gas;
}

test('an older Sheet picks up the Grants tabs and grantId column on next load', () => {
  const gas = fresh();
  const ss = gas.ss;
  // Simulate a v1 Sheet: no grant tabs, Donations header without grantId.
  ss.sheets = ss.sheets.filter((s) => s.name !== 'Grants' && s.name !== 'GrantDeadlines');
  const header = ss.getSheetByName('Donations').data[0];
  header.splice(header.indexOf('grantId'), 1);
  const data = gas.getBootstrap();
  assert.deepEqual(data.grants, []);
  assert.ok(ss.getSheetByName('Grants'));
  assert.equal(ss.getSheetByName('Donations').data[0].at(-1), 'grantId');
});

test('saveGrant validates and adds the application deadline', () => {
  const gas = fresh();
  const f = gas.saveDonor({ organization: 'Sample Foundation', donorType: 'Foundation' });
  assert.throws(() => gas.saveGrant({ title: 'x' }), /funder/);
  assert.throws(() => gas.saveGrant({ funderId: f.id }), /name/);
  assert.throws(() => gas.saveGrant({ funderId: f.id, title: 'x', status: 'Awarded' }), /amount awarded/);
  assert.throws(() => gas.saveGrant({ funderId: f.id, title: 'x', startDate: '2026-05-01', endDate: '2026-01-01' }), /ends before/);
  const g = gas.saveGrant({ funderId: f.id, title: 'Camp', status: 'Writing', amountRequested: '5000', applicationDue: '2026-12-20' });
  const data = gas.getBootstrap();
  assert.equal(data.grants[0].amountRequested, 5000);
  assert.equal(data.grants[0].applicationDue, '2026-12-20');
  assert.equal(data.deadlines.length, 1);
  assert.equal(data.deadlines[0].kind, 'Application');
  assert.equal(data.deadlines[0].grantId, g.id);
});

test('payments must match an awarded grant from the same funder', () => {
  const gas = fresh();
  const f = gas.saveDonor({ organization: 'Sample Foundation', donorType: 'Foundation' });
  const other = gas.saveDonor({ firstName: 'Ana' });
  const g = gas.saveGrant({ funderId: f.id, title: 'Camp', status: 'Submitted', amountRequested: 5000 });
  assert.throws(() => gas.saveDonation({ donorId: f.id, grantId: g.id, date: '2026-12-01', amount: 100, type: 'Grant' }), /Awarded before/);
  gas.saveGrant({ id: g.id, funderId: f.id, title: 'Camp', status: 'Awarded', amountRequested: 5000, amountAwarded: 4000, decisionDate: '2026-11-01' });
  assert.throws(() => gas.saveDonation({ donorId: other.id, grantId: g.id, date: '2026-12-01', amount: 100, type: 'Grant' }), /different funder/);
  gas.saveDonation({ donorId: f.id, grantId: g.id, date: '2026-12-01', amount: 1500, type: 'Grant' });
  assert.throws(() => gas.deleteGrant(g.id), /1 payment/);
  assert.throws(() => gas.saveGrant({ id: g.id, funderId: other.id, title: 'Camp', status: 'Awarded', amountAwarded: 4000 }), /changing the funder/);
  assert.throws(() => gas.deleteDonor(f.id), /recorded gift/);
  const s = gas.getSummary(2026).grants;
  assert.equal(s.awardedTotal, 4000);
  assert.equal(s.outstanding, 2500);
  assert.equal(s.received[g.id], 1500);
});

test('deadlines: mark done, upcoming window, overdue flag, delete with grant', () => {
  const gas = fresh();
  const f = gas.saveDonor({ organization: 'Sample Foundation', donorType: 'Foundation' });
  const g = gas.saveGrant({ funderId: f.id, title: 'Camp', status: 'Awarded', amountAwarded: 1000 });
  assert.throws(() => gas.saveDeadline({ grantId: g.id, kind: 'Final report' }), /due date/);
  const late = gas.saveDeadline({ grantId: g.id, kind: 'Interim report', dueDate: '2026-12-01' });
  gas.saveDeadline({ grantId: g.id, kind: 'Final report', dueDate: '2027-01-15' });
  gas.saveDeadline({ grantId: g.id, kind: 'Renewal', dueDate: '2027-06-01' }); // beyond 60 days
  let up = gas.getSummary(2026).grants.upcomingDeadlines;
  assert.deepEqual(up.map((d) => [d.kind, d.overdue]), [['Interim report', true], ['Final report', false]]);
  const done = gas.setDeadlineDone(late.id, true);
  assert.equal(done.doneDate, '2026-12-08');
  up = gas.getSummary(2026).grants.upcomingDeadlines;
  assert.equal(up.length, 1);
  gas.deleteGrant(g.id);
  assert.equal(gas.getBootstrap().deadlines.length, 0);
});

test('summary: pipeline, success rate, renamed fund follows grants', () => {
  const gas = fresh();
  gas.loadSampleData();
  const s = gas.getSummary(2026).grants;
  assert.equal(s.pendingCount, 1);
  assert.equal(s.pendingRequested, 8000);
  assert.equal(s.inProgressCount, 1);
  assert.equal(s.awardedCount, 2);
  assert.equal(s.awardedTotal, 40000);
  // 2026 decisions: two awarded, one declined.
  assert.equal(s.successRate, 67);
  // Language Nest: 15000 awarded, 10000 of the sample gifts linked to it.
  assert.equal(s.outstanding, 5000);
  const data = gas.getBootstrap();
  assert.equal(data.donations.filter((d) => d.grantId).length, 2);

  const fund = data.funds.find((f) => f.name === 'Food Sovereignty');
  gas.saveFund({ id: fund.id, name: 'Food & Land' });
  assert.ok(gas.getBootstrap().grants.some((g) => g.fund === 'Food & Land'));
});

test('loadSampleGrants on top of existing sample data does not duplicate', () => {
  const gas = fresh();
  gas.loadSampleData();
  const before = gas.getBootstrap();
  assert.equal(gas.loadSampleGrants(), 0);
  const after = gas.getBootstrap();
  assert.equal(after.grants.length, before.grants.length);
  assert.equal(after.donors.length, before.donors.length);
});
