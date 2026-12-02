// Stocare pe fișier JSON, cu scriere amânată (debounced) și atomică.
// Toate operațiile sunt în memorie; discul se actualizează cel mult o dată la 300 ms.
// Pentru producție (mai multe instanțe) se înlocuiește cu PostgreSQL + Redis păstrând interfața.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MEMORY_ONLY = process.env.DB_MEMORY === '1';
// Pe Vercel singurul director în care se poate scrie este /tmp (datele țin cât rulează instanța).
const DB_PATH = process.env.DB_PATH || (process.env.VERCEL ? '/tmp/nibiru-db.json' : path.join(__dirname, '..', 'storage', 'db.json'));

const COLLECTIONS = [
  'users', 'orders', 'tickets', 'inventory', 'messages', 'reservations', 'applications',
  'resale', 'waitlist', 'dropRegs', 'wallets', 'walletTx', 'referrals', 'clicks', 'tenants',
  'campaigns', 'votes', 'pledges', 'squads', 'profiles', 'connections', 'posts', 'friendships',
  'locations', 'intents', 'notifications', 'pastAttendees', 'experienceBookings', 'schedules',
  // facturare (Încasăm), marketing, statistici, hărți de locuri
  'integrations', 'promoCodes', 'trackEvents', 'segments', 'mktCampaigns', 'mktMessages', 'unsubscribes',
  'seatmaps', 'eventSeatmaps', 'seatSales',
  // decontări organizatori, acreditări
  'payoutAccounts', 'ledger', 'payouts', 'accreditations', 'accRequests', 'accScans',
  // organizatori (onboarding), casa de bilete, upgrade-uri, anulări / amânări
  'orgMembers', 'orgEvents', 'boxShifts', 'upgradeAuctions', 'upgradeBids', 'eventStatus', 'refundCases', 'orgMessages', 'loyaltyTx', 'halls', 'orgSeries', 'accessRequests', 'orgTokens', 'oauthClients', 'oauthCodes', 'mcpCalls',
];

let db = Object.fromEntries(COLLECTIONS.map((c) => [c, []]));

if (!MEMORY_ONLY) {
  try {
    const saved = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    for (const c of COLLECTIONS) if (Array.isArray(saved[c])) db[c] = saved[c];
  } catch {
    /* prima pornire */
  }
}

let timer = null;
let writing = false;
let dirty = false;

async function write() {
  if (MEMORY_ONLY) return;
  if (writing) {
    dirty = true;
    return;
  }
  writing = true;
  dirty = false;
  try {
    await fs.promises.mkdir(path.dirname(DB_PATH), { recursive: true });
    const tmp = `${DB_PATH}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(db));
    await fs.promises.rename(tmp, DB_PATH);
  } catch (e) {
    console.error('Eroare la salvarea bazei de date:', e.message);
  } finally {
    writing = false;
    if (dirty) schedule();
  }
}

function schedule() {
  if (MEMORY_ONLY || timer) return;
  timer = setTimeout(() => {
    timer = null;
    write();
  }, 300);
}

export function flushSync() {
  if (MEMORY_ONLY) return;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(db));
}

export const store = {
  all: (col) => db[col],
  find: (col, pred) => db[col].find(pred),
  filter: (col, pred) => db[col].filter(pred),
  insert(col, doc) {
    db[col].push(doc);
    schedule();
    return doc;
  },
  update(col, id, patch) {
    const doc = db[col].find((d) => d.id === id);
    if (!doc) return null;
    Object.assign(doc, patch);
    schedule();
    return doc;
  },
  remove(col, pred) {
    const before = db[col].length;
    db[col] = db[col].filter((d) => !pred(d));
    if (db[col].length !== before) schedule();
    return before - db[col].length;
  },
  touch: schedule,
};
