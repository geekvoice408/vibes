/**
 * Grants: applications to funders, awards, the payments that arrive against
 * them (Donations rows with a grantId), and the deadlines owed to each funder.
 */

/* ---------- Grants ---------- */

function saveGrant(input) {
  assertAllowed_();
  const g = cleanGrant_(input);
  return withLock_(function () {
    const funder = getRecord_('Donors', g.funderId);
    if (!funder) throw new Error('Pick the funder for this grant.');
    if (g.id) {
      const existing = getRecord_('Grants', g.id);
      if (!existing) throw new Error('Grant not found.');
      if (existing.funderId !== g.funderId && paymentsFor_(g.id).length) {
        throw new Error('This grant already has payments recorded from ' + displayName_(getRecord_('Donors', existing.funderId)) + '. Move or delete those payments before changing the funder.');
      }
      const rec = Object.assign({}, existing, g, { createdAt: existing.createdAt, updatedAt: nowIso_() });
      return updateRecord_('Grants', g.id, rec);
    }
    const rec = Object.assign(g, { id: newId_('grt'), createdAt: nowIso_(), updatedAt: nowIso_() });
    insertRecord_('Grants', rec);
    // An application due date becomes the grant's first deadline automatically.
    if (rec.applicationDue && ['Prospect', 'Writing'].indexOf(rec.status) >= 0) {
      insertRecord_('GrantDeadlines', { id: newId_('ddl'), grantId: rec.id, kind: 'Application', dueDate: rec.applicationDue, done: false, doneDate: '', notes: '' });
    }
    return rec;
  });
}

/** Deletes a grant and its deadlines. Refuses if payments are recorded against it. */
function deleteGrant(id) {
  assertAllowed_();
  return withLock_(function () {
    const paid = paymentsFor_(id);
    if (paid.length) {
      throw new Error('This grant has ' + paid.length + ' payment(s) recorded. Delete them first, or set the grant to Closed instead.');
    }
    readTable_('GrantDeadlines').filter(function (d) { return d.grantId === id; })
      .forEach(function (d) { deleteRecord_('GrantDeadlines', d.id); });
    deleteRecord_('Grants', id);
    return id;
  });
}

function cleanGrant_(input) {
  const g = {};
  SCHEMA.Grants.forEach(function (c) { if (input && input[c] !== undefined) g[c] = input[c]; });
  ['title', 'fund', 'funderContact', 'restrictions', 'notes'].forEach(function (c) {
    if (typeof g[c] === 'string') g[c] = g[c].trim();
  });
  if (!g.funderId) throw new Error('Pick the funder for this grant.');
  if (!g.title) throw new Error('Give the grant a name, e.g. "2027 Language Immersion Camp".');
  if (!g.status) g.status = 'Prospect';
  if (OPTIONS.grantStatus.indexOf(g.status) < 0) throw new Error('Unknown grant status.');
  ['amountRequested', 'amountAwarded'].forEach(function (c) {
    const n = g[c] === '' || g[c] === undefined || g[c] === null ? 0 : Math.round(Number(g[c]) * 100) / 100;
    if (!isFinite(n) || n < 0) throw new Error('Amounts must be zero or more.');
    g[c] = n;
  });
  if (AWARDED_STATUSES.indexOf(g.status) >= 0 && !(g.amountAwarded > 0)) {
    throw new Error('Enter the amount awarded for a grant marked ' + g.status + '.');
  }
  if (g.status === 'Declined') g.amountAwarded = 0;
  ['applicationDue', 'submittedDate', 'decisionDate', 'startDate', 'endDate'].forEach(function (c) {
    if (g[c] && !/^\d{4}-\d{2}-\d{2}$/.test(String(g[c]))) throw new Error('Dates must be real dates.');
    if (!g[c]) g[c] = '';
  });
  if (g.startDate && g.endDate && g.endDate < g.startDate) throw new Error('The grant period ends before it starts.');
  delete g.createdAt;
  delete g.updatedAt;
  return g;
}

function paymentsFor_(grantId) {
  return readTable_('Donations').filter(function (d) { return d.grantId === grantId; });
}

/* ---------- Deadlines ---------- */

function saveDeadline(input) {
  assertAllowed_();
  const d = {
    id: input && input.id,
    grantId: input && input.grantId,
    kind: (input && input.kind) || 'Other',
    dueDate: String((input && input.dueDate) || ''),
    done: !!(input && input.done === true),
    notes: String((input && input.notes) || '').trim()
  };
  if (OPTIONS.deadlineKind.indexOf(d.kind) < 0) throw new Error('Unknown deadline type.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dueDate)) throw new Error('Enter the due date.');
  return withLock_(function () {
    if (!getRecord_('Grants', d.grantId)) throw new Error('Grant not found.');
    if (d.id) {
      const existing = getRecord_('GrantDeadlines', d.id);
      if (!existing) throw new Error('Deadline not found.');
      d.doneDate = d.done ? (existing.doneDate || today_()) : '';
      return updateRecord_('GrantDeadlines', d.id, d);
    }
    d.id = newId_('ddl');
    d.doneDate = d.done ? today_() : '';
    return insertRecord_('GrantDeadlines', d);
  });
}

function setDeadlineDone(id, done) {
  assertAllowed_();
  return withLock_(function () {
    const d = getRecord_('GrantDeadlines', id);
    if (!d) throw new Error('Deadline not found.');
    d.done = done === true;
    d.doneDate = d.done ? today_() : '';
    return updateRecord_('GrantDeadlines', id, d);
  });
}

function deleteDeadline(id) {
  assertAllowed_();
  return withLock_(function () {
    deleteRecord_('GrantDeadlines', id);
    return id;
  });
}

/* ---------- Reporting ---------- */

/**
 * Grant numbers for a calendar year plus open deadlines. Awards count in the
 * year of their decision date (or start date if no decision date was entered).
 */
function summarizeGrants_(grants, deadlines, donations, year, today) {
  const y = String(year);
  const awardYear = function (g) { return (g.decisionDate || g.startDate || '').slice(0, 4); };
  const received = {};
  donations.forEach(function (d) { if (d.grantId) received[d.grantId] = (received[d.grantId] || 0) + d.amount; });

  const pending = grants.filter(function (g) { return g.status === 'Submitted'; });
  const inProgress = grants.filter(function (g) { return g.status === 'Prospect' || g.status === 'Writing'; });
  const awardedThisYear = grants.filter(function (g) { return AWARDED_STATUSES.indexOf(g.status) >= 0 && awardYear(g) === y; });
  const decidedThisYear = grants.filter(function (g) {
    return (AWARDED_STATUSES.indexOf(g.status) >= 0 || g.status === 'Declined') && awardYear(g) === y;
  });
  const open = grants.filter(function (g) { return g.status === 'Awarded' || g.status === 'Active'; });
  const outstanding = open.reduce(function (t, g) { return t + Math.max(0, g.amountAwarded - (received[g.id] || 0)); }, 0);

  const byGrant = {};
  grants.forEach(function (g) { byGrant[g.id] = g; });
  const horizon = addDays_(today, 60);
  const upcoming = deadlines
    .filter(function (d) { return !d.done && byGrant[d.grantId] && d.dueDate <= horizon && byGrant[d.grantId].status !== 'Declined'; })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0; })
    .map(function (d) {
      return { id: d.id, grantId: d.grantId, grantTitle: byGrant[d.grantId].title, kind: d.kind, dueDate: d.dueDate, overdue: d.dueDate < today };
    });

  const sumOf = function (arr, k) { return round2_(arr.reduce(function (t, g) { return t + (g[k] || 0); }, 0)); };
  return {
    pendingCount: pending.length,
    pendingRequested: sumOf(pending, 'amountRequested'),
    inProgressCount: inProgress.length,
    awardedCount: awardedThisYear.length,
    awardedTotal: sumOf(awardedThisYear, 'amountAwarded'),
    successRate: decidedThisYear.length ? Math.round((awardedThisYear.length / decidedThisYear.length) * 100) : null,
    outstanding: round2_(outstanding),
    received: received,
    upcomingDeadlines: upcoming
  };
}

function addDays_(isoDate, days) {
  const p = isoDate.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
  return d.toISOString().slice(0, 10);
}
