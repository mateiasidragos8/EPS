// Test de încărcare pentru coada virtuală: N utilizatori în paralel încearcă să cumpere dintr-un stoc limitat.
//
//   node loadtest/queue-sim.mjs --users 10000 --stock 5000 --batch 1000 --window 30000
//
// Comportament simulat (realist):
//   • 10% „boți” intră în prima secundă după deschiderea sălii de așteptare
//   • 60% intră în sala de așteptare înainte de deschidere, 30% după deschidere
//   • 5% dau refresh în timp ce așteaptă (își pierd tokenul) → poziția se re-trage la sorți
//   • 6% sunt admiși dar renunță (jumătate închid tab-ul → expiră, jumătate apasă „renunț”)
//   • 3% au plata refuzată la prima încercare și reîncearcă
//   • cantitate dorită: 1 bilet (75%), 2 (20%), 4 (5%)
// Fereastra de 15 minute e comprimată la --window ms ca testul să dureze câteva minute.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split('--')
    .filter(Boolean)
    .map((a) => a.trim().split(/\s+/))
    .map(([k, v]) => [k, v ?? true])
);
const BASE = new URL(args.base || 'http://localhost:4000');
const USERS = Number(args.users || 10000);
const STOCK = Number(args.stock || 5000);
const BATCH = Number(args.batch || 1000);
const WINDOW = Number(args.window || 30000);
const OPEN_IN = Number(args.openIn || 10000);
const ADMISSION = args.admission === 'waves' ? 'waves' : 'rolling';
const ADMIN_KEY = args.adminKey || process.env.ADMIN_KEY || 'nibiru-admin';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const agent = new http.Agent({ keepAlive: true, maxSockets: 512 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ metrici
const lat = { join: [], status: [], hold: [], purchase: [], leave: [] };
const statusCodes = {};
let requests = 0;
let errors = 0;
let networkRetries = 0;
const perSecond = new Map();

function request(kind, method, p, body, headers = {}) {
  const payload = body ? JSON.stringify(body) : null;
  const t0 = performance.now();
  return new Promise((resolve) => {
    const req = http.request(
      { host: BASE.hostname, port: BASE.port, path: p, method, agent, headers: { 'content-type': 'application/json', ...(payload ? { 'content-length': Buffer.byteLength(payload) } : {}), ...headers } },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          const ms = performance.now() - t0;
          if (lat[kind]) lat[kind].push(ms);
          requests++;
          const sec = Math.floor(Date.now() / 1000);
          perSecond.set(sec, (perSecond.get(sec) || 0) + 1);
          statusCodes[res.statusCode] = (statusCodes[res.statusCode] || 0) + 1;
          let json = {};
          try {
            json = JSON.parse(data);
          } catch {
            /* ignore */
          }
          resolve({ status: res.statusCode, data: json, ms });
        });
      }
    );
    req.on('error', (e) => {
      errors++;
      resolve({ status: 0, data: { error: e.message }, ms: performance.now() - t0 });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

const admin = (method, p, body) => request('admin', method, p, body, { 'x-admin-key': ADMIN_KEY });

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

function spearman(xs, ys) {
  const rank = (v) => {
    const idx = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(v.length);
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = xs.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num += (rx[i] - mx) * (ry[i] - my);
    dx += (rx[i] - mx) ** 2;
    dy += (ry[i] - my) ** 2;
  }
  return num / Math.sqrt(dx * dy);
}

// ------------------------------------------------------------------ utilizator virtual
async function user(i, drop, t0, opensAt) {
  const r = Math.random();
  const kind = i < USERS * 0.1 ? 'bot' : r < 0.67 ? 'early' : 'late'; // ~60% early / ~30% late din total
  const arrival = kind === 'bot' ? rnd(0, 200) : kind === 'early' ? rnd(200, opensAt - t0 - 300) : rnd(opensAt - t0 + 100, opensAt - t0 + 20000);
  const q = Math.random();
  const want = q < 0.75 ? 1 : q < 0.95 ? 2 : 4;
  const refresher = Math.random() < 0.05;
  const abandon = Math.random() < 0.06;
  const payFail = Math.random() < 0.03;
  const u = { i, kind, want, refresher, abandon, payFail, arrivalAt: null, wave: null, outcome: 'pending', bought: 0, redraw: null, positionAtOpen: null };

  await sleep(Math.max(0, arrival));
  u.arrivalAt = Date.now();
  const email = `lt${i}@loadtest.nibiru`;
  let res = await request('join', 'POST', `/api/drops/${drop}/join`, { email });
  // ca un browser: dacă pică conexiunea (nu un răspuns de eroare), mai încearcă de câteva ori
  for (let r = 0; r < 3 && res.status === 0; r++) {
    networkRetries++;
    await sleep(200 + r * 400 + Math.random() * 300);
    res = await request('join', 'POST', `/api/drops/${drop}/join`, { email });
  }
  if (res.status !== 200) {
    u.outcome = `join-${res.status}`;
    return u;
  }
  let token = res.data.token;
  let st = res.data;
  let refreshed = false;

  while (true) {
    if (st.state === 'waiting') {
      if (u.positionAtOpen == null && st.phase === 'open') u.positionAtOpen = st.position;
      if (u.refresher && !refreshed && st.phase !== 'waiting' && Math.random() < 0.3) {
        // „refresh”: tokenul se pierde, reintră doar cu emailul
        refreshed = true;
        const before = st.position;
        res = await request('join', 'POST', `/api/drops/${drop}/join`, { email });
        if (res.status === 200) {
          token = res.data.token;
          st = res.data;
          // `previousPosition` e măsurată de server în același moment cu re-tragerea (cu coada în mișcare,
          // poziția văzută de client cu câteva secunde înainte ar fi învechită)
          u.redraw = { before: res.data.previousPosition ?? before, after: st.position, event: res.data.event };
          continue;
        }
      }
      await sleep((st.pollMs || 2000) * rnd(0.8, 1.2));
      res = await request('status', 'GET', `/api/drops/${drop}/status?token=${token}`);
      if (res.status !== 200) {
        u.outcome = `status-${res.status}`;
        return u;
      }
      st = res.data;
      continue;
    }
    if (st.state === 'admitted') {
      u.wave = st.wave;
      u.admitSeq = st.admitSeq;
      u.admittedAt = Date.now();
      if (u.abandon) {
        if (Math.random() < 0.5) await request('leave', 'POST', `/api/drops/${drop}/leave`, { token });
        u.outcome = 'abandoned';
        return u;
      }
      await sleep(rnd(300, 3000)); // alege biletele
      res = await request('hold', 'POST', `/api/drops/${drop}/hold`, { token, qty: want });
      if (res.status !== 200) {
        u.outcome = res.data?.fields?.soldOut || res.status === 409 ? 'soldout-at-hold' : `hold-${res.status}`;
        return u;
      }
      await sleep(rnd(500, 2500)); // completează datele + plata
      let attempt = 0;
      while (attempt < 2) {
        res = await request('purchase', 'POST', `/api/drops/${drop}/purchase`, { token, simulateFail: u.payFail && attempt === 0 });
        if (res.status === 200) {
          u.bought = res.data.qty;
          u.boughtAt = Date.now();
          u.outcome = 'bought';
          return u;
        }
        if (res.status === 402) {
          u.payFailed = true;
          attempt++;
          await sleep(rnd(500, 1500));
          continue;
        }
        u.outcome = `purchase-${res.status}`;
        return u;
      }
      u.outcome = 'payment-failed';
      return u;
    }
    if (st.state === 'soldout' || st.phase === 'soldout') {
      u.outcome = 'soldout';
      return u;
    }
    u.outcome = `state-${st.state}`;
    return u;
  }
}

// ------------------------------------------------------------------ main
async function main() {
  console.log(`\n🪐 Test coadă: ${USERS.toLocaleString('ro-RO')} utilizatori · ${STOCK.toLocaleString('ro-RO')} bilete · ${ADMISSION === 'rolling' ? `admitere continuă, max ${BATCH} simultan` : `valuri de ${BATCH}`} · fereastră ${WINDOW / 1000}s (comprimat din 15 min)\n`);
  const health = await request('admin', 'GET', '/api/health');
  if (health.status !== 200) {
    console.error(`Serverul nu răspunde la ${BASE.origin}. Pornește-l cu: npm run start -w server`);
    process.exit(1);
  }
  const before = (await admin('GET', '/api/admin/overview')).data;
  const created = await admin('POST', '/api/admin/drops', { title: `LOADTEST ${new Date().toISOString()}`, eventSlug: 'kpop-days-2027', tierId: 'general', stock: STOCK, batchSize: BATCH, windowMs: WINDOW, maxPerUser: 4, opensInMs: OPEN_IN, admission: ADMISSION, loadtest: true });
  if (created.status !== 201) {
    console.error('Nu am putut crea drop-ul:', created.data);
    process.exit(1);
  }
  const dropId = created.data.id;
  const t0 = Date.now();
  const opensAt = created.data.opensAt;
  console.log(`Drop ${dropId} creat. Sala de așteptare e deschisă, vânzarea pornește în ${OPEN_IN / 1000}s.`);

  const progress = setInterval(async () => {
    const s = (await admin('GET', `/api/admin/drops/${dropId}`)).data;
    const sec = Math.floor(Date.now() / 1000) - 1;
    process.stdout.write(`  t+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s  faza=${s.phase.padEnd(8)} val=${String(s.wave).padStart(2)}  în coadă=${String(s.waiting).padStart(5)}  admiși activi=${String(s.active).padStart(4)}  vândute=${String(s.sold).padStart(5)}/${STOCK}  req/s=${perSecond.get(sec) || 0}\n`);
  }, 5000);

  const users = await Promise.all(Array.from({ length: USERS }, (_, i) => user(i, dropId, t0, opensAt)));
  clearInterval(progress);
  const totalMs = Date.now() - t0;
  const stats = (await admin('GET', `/api/admin/drops/${dropId}`)).data;
  const after = (await admin('GET', '/api/admin/overview')).data;

  // ------------------------------------------------------------------ analiză
  const outcomes = {};
  for (const u of users) outcomes[u.outcome] = (outcomes[u.outcome] || 0) + 1;
  const clientSold = users.reduce((s, u) => s + u.bought, 0);
  const ticketsIssued = after.tickets - before.tickets;
  const ordersCreated = after.orders - before.orders;

  const preOpen = users.filter((u) => u.kind !== 'late' && u.admitSeq != null);
  const rho = preOpen.length > 10 ? spearman(preOpen.map((u) => u.arrivalAt), preOpen.map((u) => u.admitSeq)) : null;
  // cât a așteptat fiecare admis de la start (sau de la sosire, dacă a venit după start) până a intrat la cumpărare
  const waits = users.filter((u) => u.admittedAt).map((u) => (u.admittedAt - Math.max(u.arrivalAt, stats.stats.openedAt)) / 1000);
  const buyersDoneAt = users.filter((u) => u.outcome === 'bought').length;
  const avgWave = (arr) => (arr.length ? (arr.reduce((s, u) => s + u.wave, 0) / arr.length).toFixed(2) : '— (neadmiși)');
  const bots = users.filter((u) => u.kind === 'bot');
  const early = users.filter((u) => u.kind === 'early');
  const late = users.filter((u) => u.kind === 'late');
  const share = (arr) => (arr.length ? (arr.filter((u) => u.outcome === 'bought').length / arr.length) * 100 : 0);
  const redraws = users.filter((u) => u.redraw && u.redraw.event === 'redrawn');
  const peakRps = Math.max(...perSecond.values());
  const activeSecs = [...perSecond.values()].filter((v) => v > 0).length;

  const latRow = (k) => ({ endpoint: k, n: lat[k].length, p50: pct(lat[k], 50).toFixed(1), p95: pct(lat[k], 95).toFixed(1), p99: pct(lat[k], 99).toFixed(1), max: pct(lat[k], 100).toFixed(1) });

  console.log('\n══════════════════ REZULTATE ══════════════════');
  console.log(`Durată totală:            ${(totalMs / 1000).toFixed(1)} s`);
  console.log(`Sold out după deschidere: ${stats.stats.soldOutAt ? ((stats.stats.soldOutAt - stats.stats.openedAt) / 1000).toFixed(1) + ' s' : 'nu (au rămas bilete)'}`);
  console.log(`Bilete vândute (server):  ${stats.sold} / ${STOCK}`);
  console.log(`Bilete cumpărate (client):${clientSold}`);
  console.log(`Bilete emise (QR):        ${ticketsIssued}`);
  console.log(`Comenzi create:           ${ordersCreated} (cumpărători: ${users.filter((u) => u.outcome === 'bought').length})`);
  console.log(`Supravânzare:             ${stats.sold > STOCK ? '❌ DA' : '✅ nu'} · consistență server=client=emise: ${stats.sold === clientSold && clientSold === ticketsIssued ? '✅' : '❌'}`);
  console.log(`Așteptare până la admitere: p50 ${pct(waits, 50).toFixed(1)} s · p95 ${pct(waits, 95).toFixed(1)} s · max ${pct(waits, 100).toFixed(1)} s (${waits.length} admiși, ${buyersDoneAt} au cumpărat)`);
  console.log(ADMISSION === 'rolling' ? `\nBlocuri de câte ${BATCH} admiși (admitere continuă):` : '\nValuri:');
  console.table(stats.stats.waves.map((w) => ({ [ADMISSION === 'rolling' ? 'bloc' : 'val']: w.wave, admiși: w.size, 'primul admis la (s)': ((w.startedAt - stats.stats.openedAt) / 1000).toFixed(1), 'ultimul admis la (s)': ((w.lastAdmitAt - stats.stats.openedAt) / 1000).toFixed(1), vândute: w.sold, expirați: w.expired, renunțat: w.left })));
  console.log('Rezultate utilizatori:');
  console.table(Object.entries(outcomes).map(([k, v]) => ({ rezultat: k, utilizatori: v, '%': ((v / USERS) * 100).toFixed(1) })));
  console.log('Corectitudine (loterie):');
  console.table([
    { grup: 'boți (prima secundă)', n: bots.length, 'val mediu': avgWave(bots.filter((u) => u.wave)), 'au cumpărat %': share(bots).toFixed(1) },
    { grup: 'sala de așteptare', n: early.length, 'val mediu': avgWave(early.filter((u) => u.wave)), 'au cumpărat %': share(early).toFixed(1) },
    { grup: 'după deschidere', n: late.length, 'val mediu': avgWave(late.filter((u) => u.wave)), 'au cumpărat %': share(late).toFixed(1) },
  ]);
  console.log(`Spearman ρ (ora sosirii ↔ valul admiterii, înainte de deschidere): ${rho?.toFixed(3)}  (≈0 = sosirea nu contează)`);
  console.log(`Refresh-uri cu re-tragere: ${redraws.length} · poziție medie înainte ${(redraws.reduce((s, u) => s + u.redraw.before, 0) / (redraws.length || 1)).toFixed(0)} → după ${(redraws.reduce((s, u) => s + u.redraw.after, 0) / (redraws.length || 1)).toFixed(0)} · cazuri în care refresh-ul a adus o poziție mai bună: ${redraws.filter((u) => u.redraw.after < u.redraw.before).length}`);
  console.log('\nTrafic:');
  console.log(`Cereri HTTP: ${requests.toLocaleString('ro-RO')} · medie ${(requests / activeSecs).toFixed(0)} req/s · vârf ${peakRps} req/s · erori de rețea: ${errors} (reîncercate automat: ${networkRetries}, utilizatori pierduți: ${users.filter((u) => u.outcome.endsWith('-0')).length})`);
  console.log(`Coduri HTTP: ${JSON.stringify(statusCodes)}`);
  console.table(['join', 'status', 'hold', 'purchase', 'leave'].map(latRow));

  // evoluția pe secunde de la deschidere: admiși și bilete vândute (cumulat), cereri pe secundă
  const openedAt = stats.stats.openedAt;
  const endSec = Math.ceil((Math.max(...users.map((u) => u.boughtAt || u.admittedAt || 0)) - openedAt) / 1000) + 1;
  const timeline = [];
  for (let t = 0; t <= endSec; t++) {
    const at = openedAt + t * 1000;
    timeline.push({ t, admitted: users.filter((u) => u.admittedAt && u.admittedAt <= at).length, sold: users.reduce((n, u) => n + (u.boughtAt && u.boughtAt <= at ? u.bought : 0), 0), rps: perSecond.get(Math.floor(at / 1000)) || 0 });
  }
  const fairness = [['bot', bots], ['early', early], ['late', late]].map(([group, arr]) => ({ group, n: arr.length, boughtPct: Number(share(arr).toFixed(1)) }));
  const redrawStats = { count: redraws.length, avgBefore: Math.round(redraws.reduce((x, u) => x + u.redraw.before, 0) / (redraws.length || 1)), avgAfter: Math.round(redraws.reduce((x, u) => x + u.redraw.after, 0) / (redraws.length || 1)), improved: redraws.filter((u) => u.redraw.after < u.redraw.before).length };
  const payFailed = users.filter((u) => u.payFailed);
  const payments = { failedFirstTry: payFailed.length, recovered: payFailed.filter((u) => u.outcome === 'bought').length };
  const out = { config: { USERS, STOCK, BATCH, WINDOW, OPEN_IN, ADMISSION }, totalMs, stats, outcomes, clientSold, ticketsIssued, ordersCreated, rho, waits: { p50: pct(waits, 50), p95: pct(waits, 95), max: pct(waits, 100) }, requests, peakRps, statusCodes, latency: ['join', 'status', 'hold', 'purchase', 'leave'].map(latRow), fairness, redraws: redrawStats, payments, timeline };
  fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true });
  const file = path.join(__dirname, 'results', `queue-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`\nRaport salvat: ${file}`);
  agent.destroy();
}

main();
