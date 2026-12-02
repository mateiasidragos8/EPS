// Test de stres pentru coada virtuală: crește numărul de oameni pe minut până apar erori, ca să aflăm limita
// unui singur proces de server (vânzare + plăți simulate). Generatorul de trafic rulează pe mai multe fire
// (worker_threads), ca să nu fie el gâtuirea.
//
//   DB_MEMORY=1 PORT=4100 node index.js        (server separat, în memorie: testul creează comenzi reale în baza lui)
//   node loadtest/stress.mjs --base http://localhost:4100 --users 40000 --arrival 30 --batch 4000 --window 30000 --threads 12 [--monitor file.jsonl]
//
//   --users     câți oameni vin în total
//   --arrival   în câte secunde vin toți (de la deschiderea sălii de așteptare) → oameni pe minut = users / arrival × 60
//   --batch     câți cumpără simultan (admitere continuă)
//   --window    fereastra de cumpărare (15 min comprimate, ms)
//   --monitor   fișierul JSONL scris de serverul pornit cu `--import ./loadtest/monitor.mjs` (MONITOR_FILE)
//
// Comportament: 10% boți în primele 200 ms, restul uniform în fereastra de sosire; vânzarea pornește la --openIn ms.
// 6% renunță (jumătate apasă „Renunț”, jumătate închid tab-ul), 3% au plata refuzată la prima încercare.
// O cerere fără răspuns în 10 s = eșec; un utilizator care nu primește răspuns de 5 ori la rând „pleacă” (site picat).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);
const KINDS = ['join', 'status', 'hold', 'purchase', 'leave'];
const TIMEOUT = 10_000;

function client(baseUrl, maxSockets) {
  const BASE = new URL(baseUrl);
  const agent = new http.Agent({ keepAlive: true, maxSockets });
  const lat = Object.fromEntries(KINDS.map((k) => [k, []]));
  const codes = {};
  const perSecond = new Map();
  let requests = 0;
  let failures = 0; // fără răspuns (eroare de rețea sau timeout)
  const request = (kind, method, p, body, headers = {}) => {
    const payload = body ? JSON.stringify(body) : null;
    const t0 = performance.now();
    return new Promise((resolve) => {
      let done = false;
      const finish = (r) => {
        if (done) return;
        done = true;
        resolve(r);
      };
      const req = http.request({ host: BASE.hostname, port: BASE.port, path: p, method, agent, headers: { 'content-type': 'application/json', ...(payload ? { 'content-length': Buffer.byteLength(payload) } : {}), ...headers } }, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          const ms = performance.now() - t0;
          if (lat[kind]) lat[kind].push(ms);
          requests++;
          const sec = Math.floor(Date.now() / 1000);
          perSecond.set(sec, (perSecond.get(sec) || 0) + 1);
          codes[res.statusCode] = (codes[res.statusCode] || 0) + 1;
          let json = {};
          try {
            json = JSON.parse(data);
          } catch {
            /* răspuns gol */
          }
          finish({ status: res.statusCode, data: json, ms });
        });
      });
      req.setTimeout(TIMEOUT, () => req.destroy(new Error('timeout')));
      req.on('error', (e) => {
        failures++;
        codes[e.message === 'timeout' ? 'timeout' : 'net'] = (codes[e.message === 'timeout' ? 'timeout' : 'net'] || 0) + 1;
        finish({ status: 0, data: { error: e.message }, ms: performance.now() - t0 });
      });
      if (payload) req.write(payload);
      req.end();
    });
  };
  return { request, lat, codes, perSecond, stats: () => ({ requests, failures }) };
}

// ------------------------------------------------------------------ fir de lucru: o felie de utilizatori
async function runWorker({ base, dropId, t0, opensAt, users, total, arrivalMs, maxSockets }) {
  const c = client(base, maxSockets);
  const sim = async (i) => {
    const kind = i < total * 0.1 ? 'bot' : 'fan';
    const arrival = kind === 'bot' ? rnd(0, 200) : rnd(0, arrivalMs);
    const want = ((q) => (q < 0.75 ? 1 : q < 0.95 ? 2 : 4))(Math.random());
    const abandon = Math.random() < 0.06;
    const payFail = Math.random() < 0.03;
    const u = { kind, outcome: 'pending', bought: 0, arrivalAt: 0, admittedAt: 0, boughtAt: 0, payFailed: false, preOpen: false };
    await sleep(Math.max(0, t0 + arrival - Date.now()));
    u.arrivalAt = Date.now();
    u.preOpen = u.arrivalAt < opensAt;
    const email = `st${i}@loadtest.nibiru`;
    let res;
    for (let a = 0; a < 4; a++) {
      res = await c.request('join', 'POST', `/api/drops/${dropId}/join`, { email });
      if (res.status !== 0) break;
      await sleep(500 + a * 1000);
    }
    if (res.status !== 200) {
      u.outcome = res.status === 0 ? 'gave-up' : `join-${res.status}`;
      return u;
    }
    const token = res.data.token;
    let st = res.data;
    let misses = 0;
    for (;;) {
      if (st.state === 'waiting') {
        await sleep((st.pollMs || 2000) * rnd(0.8, 1.2));
        res = await c.request('status', 'GET', `/api/drops/${dropId}/status?token=${token}`);
        if (res.status === 0) {
          if (++misses >= 5) {
            u.outcome = 'gave-up';
            return u;
          }
          continue;
        }
        misses = 0;
        if (res.status !== 200) {
          u.outcome = `status-${res.status}`;
          return u;
        }
        st = res.data;
        continue;
      }
      if (st.state === 'admitted') {
        u.admittedAt = Date.now();
        if (abandon) {
          if (Math.random() < 0.5) await c.request('leave', 'POST', `/api/drops/${dropId}/leave`, { token });
          u.outcome = 'abandoned';
          return u;
        }
        await sleep(rnd(300, 3000));
        res = await c.request('hold', 'POST', `/api/drops/${dropId}/hold`, { token, qty: want });
        if (res.status !== 200) {
          u.outcome = res.status === 409 ? 'soldout-at-hold' : res.status === 0 ? 'gave-up' : `hold-${res.status}`;
          return u;
        }
        await sleep(rnd(500, 2500));
        for (let attempt = 0; attempt < 3; attempt++) {
          res = await c.request('purchase', 'POST', `/api/drops/${dropId}/purchase`, { token, simulateFail: payFail && attempt === 0 });
          if (res.status === 200) {
            u.bought = res.data.qty;
            u.boughtAt = Date.now();
            u.outcome = 'bought';
            return u;
          }
          if (res.status === 402) {
            u.payFailed = true;
            await sleep(rnd(500, 1500));
            continue;
          }
          u.outcome = res.status === 0 ? 'payment-timeout' : `purchase-${res.status}`;
          return u;
        }
        u.outcome = 'payment-failed';
        return u;
      }
      u.outcome = st.state === 'soldout' || st.phase === 'soldout' ? 'soldout' : `state-${st.state}`;
      return u;
    }
  };
  const results = await Promise.all(users.map((i) => sim(i)));
  const s = c.stats();
  parentPort.postMessage({
    results: results.map((u) => [u.kind === 'bot' ? 1 : 0, u.outcome, u.bought, u.arrivalAt, u.admittedAt, u.boughtAt, u.payFailed ? 1 : 0, u.preOpen ? 1 : 0]),
    lat: Object.fromEntries(KINDS.map((k) => [k, Float64Array.from(c.lat[k])])),
    codes: c.codes,
    perSecond: [...c.perSecond.entries()],
    requests: s.requests,
    failures: s.failures,
  });
}

if (!isMainThread) {
  runWorker(workerData).catch((e) => {
    parentPort.postMessage({ error: String(e?.stack || e) });
  });
} else {
  // ------------------------------------------------------------------ coordonator
  const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((a) => a.trim().split(/\s+/)).map(([k, v]) => [k, v ?? true]));
  // fără valoare implicită: fiecare bilet vândut în test devine o comandă în baza serverului țintă, deci
  // testul se rulează doar pe un server separat, în memorie (DB_MEMORY=1 PORT=4100), niciodată pe cel de dezvoltare
  const BASE = args.base;
  if (!BASE || BASE === true) {
    console.error('Lipsește --base. Pornește un server separat: DB_MEMORY=1 PORT=4100 node index.js, apoi --base http://localhost:4100');
    process.exit(1);
  }
  const USERS = Number(args.users || 20000);
  const STOCK = Number(args.stock || Math.round(USERS / 2));
  const BATCH = Number(args.batch || 2000);
  const WINDOW = Number(args.window || 30000);
  const OPEN_IN = Number(args.openIn || 10000);
  const ARRIVAL = Number(args.arrival || 30) * 1000;
  const THREADS = Number(args.threads || Math.max(2, Math.min(12, os.cpus().length - 4)));
  const ADMIN_KEY = args.adminKey || process.env.ADMIN_KEY || 'nibiru-admin';
  const MONITOR = args.monitor || null;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const c = client(BASE, 8);
  const admin = (method, p, body) => c.request('admin', method, p, body, { 'x-admin-key': ADMIN_KEY });
  const pct = (arr, p) => {
    if (!arr.length) return 0;
    const s = Float64Array.from(arr).sort();
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  };

  const perMin = Math.round((USERS / ARRIVAL) * 60_000);
  console.log(`\n🪐 Stres: ${USERS.toLocaleString('ro-RO')} oameni în ${ARRIVAL / 1000}s (~${perMin.toLocaleString('ro-RO')}/min) · ${STOCK.toLocaleString('ro-RO')} bilete · ${BATCH.toLocaleString('ro-RO')} cumpără simultan · fereastră ${WINDOW / 1000}s · ${THREADS} fire`);
  const health = await c.request('admin', 'GET', '/api/health');
  if (health.status !== 200) {
    console.error(`Serverul nu răspunde la ${BASE}.`);
    process.exit(1);
  }
  const before = (await admin('GET', '/api/admin/overview')).data;
  const created = await admin('POST', '/api/admin/drops', { title: `STRESS ${new Date().toISOString()}`, eventSlug: 'kpop-days-2027', tierId: 'general', stock: STOCK, batchSize: BATCH, windowMs: WINDOW, maxPerUser: 4, opensInMs: OPEN_IN, admission: 'rolling', loadtest: true });
  if (created.status !== 201) {
    console.error('Nu am putut crea drop-ul:', created.data);
    process.exit(1);
  }
  const dropId = created.data.id;
  const t0 = Date.now() + 1500; // timp pentru pornirea firelor
  const opensAt = created.data.opensAt;

  const slices = Array.from({ length: THREADS }, () => []);
  for (let i = 0; i < USERS; i++) slices[i % THREADS].push(i);
  const progress = setInterval(async () => {
    const s = (await admin('GET', `/api/admin/drops/${dropId}`)).data;
    if (s?.phase) console.log(`  t+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s  faza=${String(s.phase).padEnd(8)} în coadă=${String(s.waiting).padStart(6)}  cumpără=${String(s.active).padStart(5)}  vândute=${String(s.sold).padStart(6)}/${STOCK}`);
  }, 5000);
  const outs = await Promise.all(
    slices.map(
      (users) =>
        new Promise((resolve, reject) => {
          const w = new Worker(fileURLToPath(import.meta.url), { workerData: { base: BASE, dropId, t0, opensAt, users, total: USERS, arrivalMs: ARRIVAL, maxSockets: Math.max(32, Math.ceil(2048 / THREADS)) }, resourceLimits: { maxOldGenerationSizeMb: 2048 } });
          w.once('message', (m) => (m.error ? reject(new Error(m.error)) : resolve(m)));
          w.once('error', reject);
        })
    )
  );
  clearInterval(progress);
  await sleep(1000);
  const stats = (await admin('GET', `/api/admin/drops/${dropId}`)).data;
  const after = (await admin('GET', '/api/admin/overview')).data;

  // ------------------------------------------------------------------ analiză
  const rows = outs.flatMap((o) => o.results);
  const outcomes = {};
  for (const r of rows) outcomes[r[1]] = (outcomes[r[1]] || 0) + 1;
  const clientSold = rows.reduce((s, r) => s + r[2], 0);
  const lat = Object.fromEntries(KINDS.map((k) => [k, outs.flatMap((o) => Array.from(o.lat[k]))]));
  const codes = {};
  for (const o of outs) for (const [k, v] of Object.entries(o.codes)) codes[k] = (codes[k] || 0) + v;
  const perSecond = new Map();
  for (const o of outs) for (const [s, n] of o.perSecond) perSecond.set(s, (perSecond.get(s) || 0) + n);
  const requests = outs.reduce((s, o) => s + o.requests, 0);
  const failures = outs.reduce((s, o) => s + o.failures, 0);
  const http5xx = Object.entries(codes).filter(([k]) => /^5/.test(k)).reduce((s, [, v]) => s + v, 0);
  const openedAt = stats.stats?.openedAt || opensAt;
  const waits = rows.filter((r) => r[4]).map((r) => (r[4] - Math.max(r[3], openedAt)) / 1000);
  const bots = rows.filter((r) => r[0] === 1);
  const fans = rows.filter((r) => r[0] === 0 && r[7] === 1);
  const share = (arr) => (arr.length ? (arr.filter((r) => r[1] === 'bought').length / arr.length) * 100 : 0);
  const payFailed = rows.filter((r) => r[6] === 1);
  const gaveUp = rows.filter((r) => ['gave-up', 'payment-timeout'].includes(r[1])).length;
  const purchaseTimeouts = rows.filter((r) => r[1] === 'payment-timeout').length;
  const latRow = (k) => ({ endpoint: k, n: lat[k].length, p50: +pct(lat[k], 50).toFixed(1), p95: +pct(lat[k], 95).toFixed(1), p99: +pct(lat[k], 99).toFixed(1), max: +pct(lat[k], 100).toFixed(1) });
  const secs = [...perSecond.keys()].sort((a, b) => a - b);
  const timeline = secs.map((s) => [s - Math.floor(t0 / 1000), perSecond.get(s)]);
  let monitor = null;
  if (MONITOR && fs.existsSync(MONITOR)) {
    const lines = fs.readFileSync(MONITOR, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.t >= t0 + 1000 && l.t <= Date.now());
    monitor = {
      eluMax: Math.max(...lines.map((l) => l.elu)),
      eluAvgBusy: lines.filter((l) => l.elu > 0.05).reduce((s, l) => s + l.elu, 0) / Math.max(1, lines.filter((l) => l.elu > 0.05).length),
      lagP99Max: Math.max(...lines.map((l) => l.lagP99)),
      lagMax: Math.max(...lines.map((l) => l.lagMax)),
      rssMaxMB: Math.max(...lines.map((l) => l.rssMB)),
      series: lines.map((l) => [Math.round((l.t - t0) / 1000), +l.elu.toFixed(3), +l.lagP99.toFixed(1)]),
    };
  }
  const report = {
    config: { USERS, STOCK, BATCH, WINDOW, OPEN_IN, ARRIVAL, THREADS, perMin, store: process.env.STRESS_STORE || 'memory' },
    soldOutS: stats.stats?.soldOutAt ? +((stats.stats.soldOutAt - openedAt) / 1000).toFixed(1) : null,
    sold: stats.sold,
    clientSold,
    ticketsIssued: after.tickets - before.tickets,
    oversell: stats.sold > STOCK,
    consistent: stats.sold === clientSold && clientSold === after.tickets - before.tickets,
    outcomes,
    requests,
    failures,
    http5xx,
    failRate: +((failures + http5xx) / Math.max(1, requests + failures) * 100).toFixed(2),
    usersLost: gaveUp,
    usersLostPct: +((gaveUp / USERS) * 100).toFixed(2),
    purchaseTimeouts,
    peakRps: Math.max(...perSecond.values()),
    waits: { p50: +pct(waits, 50).toFixed(1), p95: +pct(waits, 95).toFixed(1), max: +pct(waits, 100).toFixed(1) },
    fairness: { botsBoughtPct: +share(bots).toFixed(1), waitingRoomBoughtPct: +share(fans).toFixed(1) },
    payments: { failedFirstTry: payFailed.length, recovered: payFailed.filter((r) => r[1] === 'bought').length },
    latency: KINDS.map(latRow),
    codes,
    monitor,
    timeline,
  };
  console.log('\n══════════ REZULTATE ══════════');
  console.log(`Oameni pe minut: ~${perMin.toLocaleString('ro-RO')} · cereri: ${requests.toLocaleString('ro-RO')} · vârf ${report.peakRps.toLocaleString('ro-RO')} req/s`);
  console.log(`Vândute: ${stats.sold}/${STOCK} · client ${clientSold} · bilete emise ${report.ticketsIssued} · peste stoc: ${report.oversell ? 'DA' : 'nu'} · consistent: ${report.consistent ? 'da' : 'NU'}`);
  console.log(`Sold out după: ${report.soldOutS ?? '—'} s · așteptare p50/p95: ${report.waits.p50}/${report.waits.p95} s`);
  console.log(`Eșecuri (fără răspuns în 10 s / 5xx): ${failures} / ${http5xx} = ${report.failRate}% · utilizatori care au renunțat din cauza erorilor: ${gaveUp} (${report.usersLostPct}%) · plăți fără răspuns: ${purchaseTimeouts}`);
  console.log(`Boți au cumpărat ${report.fairness.botsBoughtPct}% · sala de așteptare ${report.fairness.waitingRoomBoughtPct}% · plăți refuzate recuperate ${report.payments.recovered}/${report.payments.failedFirstTry}`);
  console.table(report.latency);
  if (monitor) console.log(`Server: event loop ocupat max ${(monitor.eluMax * 100).toFixed(0)}% (medie în vârf ${(monitor.eluAvgBusy * 100).toFixed(0)}%) · întârziere bucla p99 max ${monitor.lagP99Max.toFixed(0)} ms · max ${monitor.lagMax.toFixed(0)} ms · memorie ${monitor.rssMaxMB.toFixed(0)} MB`);
  console.log('Rezultate:', JSON.stringify(outcomes));
  fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true });
  const file = path.join(__dirname, 'results', `stress-${USERS}-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`Raport: ${file}`);
  process.exit(0);
}
