/**
 * Public API called from the browser with google.script.run.
 * Every function checks the allowlist, validates input, and returns plain JSON.
 */

function getBootstrap() {
  assertAllowed_();
  withLock_(function () { ensureTabs_(getSpreadsheet_()); });
  return {
    donors: readTable_('Donors'),
    donations: readTable_('Donations'),
    funds: readTable_('Funds'),
    grants: readTable_('Grants'),
    deadlines: readTable_('GrantDeadlines'),
    options: OPTIONS,
    today: today_(),
    user: Session.getActiveUser().getEmail() || ''
  };
}

/* ---------- Donors ---------- */

function saveDonor(input) {
  assertAllowed_();
  const d = cleanDonor_(input);
  return withLock_(function () {
    if (d.id) {
      const existing = getRecord_('Donors', d.id);
      if (!existing) throw new Error('Donor not found.');
      const rec = Object.assign({}, existing, d, { createdAt: existing.createdAt, updatedAt: nowIso_() });
      return updateRecord_('Donors', d.id, rec);
    }
    const rec = Object.assign(d, { id: newId_('dnr'), createdAt: nowIso_(), updatedAt: nowIso_() });
    return insertRecord_('Donors', rec);
  });
}

function deleteDonor(id) {
  assertAllowed_();
  return withLock_(function () {
    const gifts = readTable_('Donations').filter(function (g) { return g.donorId === id; });
    if (gifts.length) {
      throw new Error('This donor has ' + gifts.length + ' recorded gift(s). Delete or reassign them first, or mark the donor "Do not contact" instead.');
    }
    const grants = readTable_('Grants').filter(function (g) { return g.funderId === id; });
    if (grants.length) {
      throw new Error('This funder has ' + grants.length + ' grant(s) on file. Delete those first.');
    }
    deleteRecord_('Donors', id);
    return id;
  });
}

function cleanDonor_(input) {
  const d = {};
  SCHEMA.Donors.forEach(function (c) { if (input && input[c] !== undefined) d[c] = input[c]; });
  ['firstName', 'lastName', 'organization', 'email', 'phone', 'address', 'city', 'state', 'zip', 'tribalAffiliation', 'notes']
    .forEach(function (c) { if (typeof d[c] === 'string') d[c] = d[c].trim(); });
  if (!d.firstName && !d.lastName && !d.organization) {
    throw new Error('Enter a name or an organization.');
  }
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) throw new Error('That email address doesn\'t look right.');
  if (d.donorType && OPTIONS.donorType.indexOf(d.donorType) < 0) throw new Error('Unknown donor type.');
  if (!d.donorType) d.donorType = d.organization && !d.firstName ? 'Other' : 'Individual';
  d.doNotContact = d.doNotContact === true;
  d.anonymous = d.anonymous === true;
  delete d.createdAt;
  delete d.updatedAt;
  return d;
}

/* ---------- Donations ---------- */

function saveDonation(input) {
  assertAllowed_();
  const g = cleanDonation_(input);
  return withLock_(function () {
    if (!getRecord_('Donors', g.donorId)) throw new Error('Pick a donor for this gift.');
    if (g.grantId) {
      const grant = getRecord_('Grants', g.grantId);
      if (!grant) throw new Error('That grant no longer exists.');
      if (grant.funderId !== g.donorId) throw new Error('That grant is from a different funder than this gift.');
      if (AWARDED_STATUSES.indexOf(grant.status) < 0) throw new Error('Mark the grant Awarded before recording payments against it.');
    }
    if (g.id) {
      const existing = getRecord_('Donations', g.id);
      if (!existing) throw new Error('Gift not found.');
      const rec = Object.assign({}, existing, g, { createdAt: existing.createdAt, updatedAt: nowIso_() });
      return updateRecord_('Donations', g.id, rec);
    }
    const rec = Object.assign(g, { id: newId_('gft'), createdAt: nowIso_(), updatedAt: nowIso_() });
    return insertRecord_('Donations', rec);
  });
}

function deleteDonation(id) {
  assertAllowed_();
  return withLock_(function () {
    deleteRecord_('Donations', id);
    return id;
  });
}

/** Marks gifts as thanked. Returns the updated records. */
function markAcknowledged(ids) {
  assertAllowed_();
  if (!Array.isArray(ids) || !ids.length) return [];
  return withLock_(function () {
    const day = today_();
    return readTable_('Donations')
      .filter(function (g) { return ids.indexOf(g.id) >= 0 && !g.acknowledged; })
      .map(function (g) {
        g.acknowledged = true;
        g.acknowledgedAt = day;
        g.updatedAt = nowIso_();
        return updateRecord_('Donations', g.id, g);
      });
  });
}

function cleanDonation_(input) {
  const g = {};
  SCHEMA.Donations.forEach(function (c) { if (input && input[c] !== undefined) g[c] = input[c]; });
  if (!g.grantId) g.grantId = '';
  ['fund', 'campaign', 'inKindDescription', 'receiptNumber', 'notes'].forEach(function (c) {
    if (typeof g[c] === 'string') g[c] = g[c].trim();
  });
  if (!g.donorId) throw new Error('Pick a donor for this gift.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(g.date || ''))) throw new Error('Enter the gift date.');
  const amt = Math.round(Number(g.amount) * 100) / 100;
  if (!isFinite(amt) || amt <= 0) throw new Error('Amount must be more than zero.');
  g.amount = amt;
  if (g.method && OPTIONS.method.indexOf(g.method) < 0) throw new Error('Unknown payment method.');
  if (g.type && OPTIONS.donationType.indexOf(g.type) < 0) throw new Error('Unknown gift type.');
  if ((g.type === 'In-kind' || g.method === 'In-kind') && !g.inKindDescription) {
    throw new Error('Describe the in-kind gift (and use its fair market value as the amount).');
  }
  g.acknowledged = g.acknowledged === true;
  if (g.acknowledged && !g.acknowledgedAt) g.acknowledgedAt = today_();
  if (!g.acknowledged) g.acknowledgedAt = '';
  delete g.createdAt;
  delete g.updatedAt;
  return g;
}

/* ---------- Funds ---------- */

function saveFund(input) {
  assertAllowed_();
  const f = {
    id: input && input.id,
    name: String((input && input.name) || '').trim(),
    description: String((input && input.description) || '').trim(),
    goal: Number((input && input.goal) || 0),
    active: !(input && input.active === false)
  };
  if (!f.name) throw new Error('Fund name is required.');
  if (!isFinite(f.goal) || f.goal < 0) throw new Error('Goal must be zero or more.');
  return withLock_(function () {
    const clash = readTable_('Funds').filter(function (x) {
      return x.name.toLowerCase() === f.name.toLowerCase() && x.id !== f.id;
    });
    if (clash.length) throw new Error('A fund with that name already exists.');
    if (f.id) {
      const old = getRecord_('Funds', f.id);
      if (!old) throw new Error('Fund not found.');
      updateRecord_('Funds', f.id, f);
      // Keep gifts and grants pointing at the renamed fund.
      if (old.name !== f.name) {
        ['Donations', 'Grants'].forEach(function (tab) {
          readTable_(tab).filter(function (r) { return r.fund === old.name; }).forEach(function (r) {
            r.fund = f.name;
            updateRecord_(tab, r.id, r);
          });
        });
      }
      return f;
    }
    f.id = newId_('fnd');
    return insertRecord_('Funds', f);
  });
}

/* ---------- Reporting ---------- */

/**
 * Dashboard numbers for a calendar year. Pure function of the data so it can
 * be unit-tested and reused by the browser for instant filtering.
 */
function getSummary(year) {
  assertAllowed_();
  const y = Number(year) || Number(today_().slice(0, 4));
  const donations = readTable_('Donations');
  const summary = summarize_(readTable_('Donors'), donations, readTable_('Funds'), y);
  summary.grants = summarizeGrants_(readTable_('Grants'), readTable_('GrantDeadlines'), donations, y, today_());
  return summary;
}

function summarize_(donors, donations, funds, year) {
  const y = String(year), py = String(year - 1);
  const byId = {};
  donors.forEach(function (d) { byId[d.id] = d; });
  const inYear = donations.filter(function (g) { return g.date.slice(0, 4) === y; });
  const lastYear = donations.filter(function (g) { return g.date.slice(0, 4) === py; });
  const sum = function (arr) { return round2_(arr.reduce(function (t, g) { return t + g.amount; }, 0)); };

  const donorsThis = uniq_(inYear.map(function (g) { return g.donorId; }));
  const donorsLast = uniq_(lastYear.map(function (g) { return g.donorId; }));
  const firstGift = {};
  donations.forEach(function (g) {
    if (!firstGift[g.donorId] || g.date < firstGift[g.donorId]) firstGift[g.donorId] = g.date;
  });

  const byFund = {};
  funds.forEach(function (f) { byFund[f.name] = { fund: f.name, total: 0, count: 0, goal: f.goal || 0 }; });
  inYear.forEach(function (g) {
    const k = g.fund || 'Unassigned';
    if (!byFund[k]) byFund[k] = { fund: k, total: 0, count: 0, goal: 0 };
    byFund[k].total = round2_(byFund[k].total + g.amount);
    byFund[k].count++;
  });

  const byType = {};
  inYear.forEach(function (g) {
    const t = (byId[g.donorId] && byId[g.donorId].donorType) || 'Other';
    byType[t] = round2_((byType[t] || 0) + g.amount);
  });

  const byMonth = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  inYear.forEach(function (g) { byMonth[Number(g.date.slice(5, 7)) - 1] += g.amount; });

  const perDonor = {};
  inYear.forEach(function (g) { perDonor[g.donorId] = (perDonor[g.donorId] || 0) + g.amount; });
  const topDonors = Object.keys(perDonor)
    .map(function (id) { return { donorId: id, name: displayName_(byId[id]), total: round2_(perDonor[id]) }; })
    .sort(function (a, b) { return b.total - a.total; })
    .slice(0, 10);

  // LYBUNT: gave Last Year But Unfortunately Not This year — the follow-up list.
  const lapsed = donorsLast
    .filter(function (id) { return donorsThis.indexOf(id) < 0; })
    .map(function (id) {
      const last = lastYear.filter(function (g) { return g.donorId === id; });
      return { donorId: id, name: displayName_(byId[id]), lastYearTotal: sum(last), doNotContact: !!(byId[id] && byId[id].doNotContact) };
    })
    .sort(function (a, b) { return b.lastYearTotal - a.lastYearTotal; });

  const retained = donorsLast.filter(function (id) { return donorsThis.indexOf(id) >= 0; }).length;

  return {
    year: year,
    total: sum(inYear),
    giftCount: inYear.length,
    donorCount: donorsThis.length,
    averageGift: inYear.length ? round2_(sum(inYear) / inYear.length) : 0,
    newDonors: donorsThis.filter(function (id) { return firstGift[id].slice(0, 4) === y; }).length,
    retentionRate: donorsLast.length ? Math.round((retained / donorsLast.length) * 100) : null,
    lastYearTotal: sum(lastYear),
    byFund: Object.keys(byFund).map(function (k) { return byFund[k]; }).sort(function (a, b) { return b.total - a.total; }),
    byDonorType: Object.keys(byType).map(function (k) { return { type: k, total: byType[k] }; }).sort(function (a, b) { return b.total - a.total; }),
    byMonth: byMonth.map(round2_),
    topDonors: topDonors,
    lapsed: lapsed,
    unacknowledged: donations.filter(function (g) { return !g.acknowledged; }).length
  };
}

/* ---------- Export ---------- */

/** CSV text for one tab, for download from the browser. */
function exportCsv(name) {
  assertAllowed_();
  if (!SCHEMA[name]) throw new Error('Unknown table.');
  const cols = SCHEMA[name];
  const esc = function (v) {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // keep spreadsheet apps from running formulas
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [cols.join(',')];
  readTable_(name).forEach(function (r) { lines.push(cols.map(function (c) { return esc(r[c]); }).join(',')); });
  return lines.join('\r\n');
}

/* ---------- helpers ---------- */

function displayName_(d) {
  if (!d) return '(deleted donor)';
  const person = [d.firstName, d.lastName].filter(String).join(' ');
  return d.organization ? (person ? d.organization + ' (' + person + ')' : d.organization) : person;
}

function uniq_(arr) {
  return arr.filter(function (v, i) { return arr.indexOf(v) === i; });
}

function round2_(n) {
  return Math.round(n * 100) / 100;
}
