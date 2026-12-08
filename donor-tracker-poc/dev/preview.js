#!/usr/bin/env node
// Local preview: serves the real front end against the real server code running
// on in-memory mock sheets. No Google account needed.
//   node dev/preview.js            -> http://localhost:8787
//   PORT=9000 node dev/preview.js
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { createGas } = require('../test/gas-mock');

const SRC = path.join(__dirname, '..', 'src');
const gas = createGas();
gas.setup();
gas.loadSampleData();

const CALLABLE = new Set(['getBootstrap', 'saveDonor', 'deleteDonor', 'saveDonation', 'deleteDonation', 'markAcknowledged', 'saveFund', 'getSummary', 'exportCsv', 'saveGrant', 'deleteGrant', 'saveDeadline', 'setDeadlineDone', 'deleteDeadline']);

// Stand-in for google.script.run that calls this server over fetch.
const SHIM = `<script>
window.google = { script: { get run() {
  const h = { ok: () => {}, fail: (e) => console.error(e) };
  const p = new Proxy({}, { get(_, name) {
    if (name === 'withSuccessHandler') return (f) => { h.ok = f; return p; };
    if (name === 'withFailureHandler') return (f) => { h.fail = f; return p; };
    return (...args) => fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
      .then((r) => r.json()).then((j) => j.error ? h.fail(new Error(j.error)) : h.ok(j.result));
  } });
  return p;
} } };
</script>`;

function render() {
  const read = (n) => fs.readFileSync(path.join(SRC, n + '.html'), 'utf8');
  return read('Index')
    .replace(/<\?!= include\('(\w+)'\); \?>/g, (_, n) => read(n))
    .replace('<head>', '<head>' + SHIM);
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/api/')) {
    const fn = req.url.slice(5);
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let out;
      try {
        if (!CALLABLE.has(fn)) throw new Error('Unknown function ' + fn);
        out = { result: gas[fn](...JSON.parse(body || '[]')) };
      } catch (e) {
        out = { error: e.message };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out === undefined ? null : out));
    });
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(render());
}).listen(Number(process.env.PORT) || 8787, () => {
  console.log('Donor Tracker preview on http://localhost:' + (Number(process.env.PORT) || 8787));
});
