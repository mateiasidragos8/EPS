import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { flushSync } from './lib/store.js';
import { fail } from './lib/http.js';
import { DropManager } from './lib/queue.js';
import { expirePendingOrders } from './lib/orders.js';
import { events as festivalEvents, CATEGORIES } from './data/events.js';
import { cityEvents } from './data/platform.js';
import { seatedEvents } from './lib/seats.js';

import catalog from './routes/catalog.js';
import account from './routes/account.js';
import orders from './routes/orders.js';
import resale from './routes/resale.js';
import drops from './routes/drops.js';
import wallet from './routes/wallet.js';
import ambassador from './routes/ambassador.js';
import demand from './routes/demand.js';
import assistant from './routes/assistant.js';
import squad from './routes/squad.js';
import social from './routes/social.js';
import friends from './routes/friends.js';
import memories from './routes/memories.js';
import admin from './routes/admin.js';
import invoicing from './routes/invoicing.js';
import marketing from './routes/marketing.js';
import analytics from './routes/analytics.js';
import seatmaps from './routes/seatmaps.js';
import payouts from './routes/payouts.js';
import accreditations from './routes/accreditations.js';
import locale from './routes/locale.js';
import organizer from './routes/organizer.js';
import boxoffice from './routes/boxoffice.js';
import aftersale from './routes/aftersale.js';
import orgtools from './routes/orgtools.js';
import orgplus from './routes/orgplus.js';
import series from './routes/series.js';
import mcp, { wellKnown } from './routes/mcp.js';
import { applyPricePhases } from './lib/pricephases.js';
import { publishedOrgEvents, seedOrgDemo, ORG_CATEGORIES } from './lib/organizers.js';
import { applyEventStatus, startCancellationWorker } from './lib/cancellations.js';
import { startUpgradeWorker } from './lib/upgrades.js';
import { startPayoutWorker } from './lib/payouts.js';
import { startInvoiceWorker } from './lib/invoicing.js';
import { ensureSeatedSeed } from './lib/seats.js';
import { seedDemoAccounts, demoAccountsView } from './lib/demo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4000;

// ------------------------------------------------------------------ context partajat
let cityCache = { day: null, list: [] };
function allEvents() {
  const day = new Date().toDateString();
  if (cityCache.day !== day) cityCache = { day, list: cityEvents() };
  // + evenimentele publicate de organizatori; anulările / amânările se aplică peste toate
  // fazele de preț programate (Early Bird → Standard → …) se aplică înainte de anulări / amânări
  return applyEventStatus(applyPricePhases([...festivalEvents, ...seatedEvents, ...cityCache.list, ...publishedOrgEvents()])).sort((a, b) => a.start.localeCompare(b.start));
}

const ctx = {
  get events() {
    return allEvents();
  },
  categories: { ...ORG_CATEGORIES, ...CATEGORIES, oras: 'În oraș', seated: 'Cu loc numerotat' },
  drops: new DropManager(),
};

// ------------------------------------------------------------------ app
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
// conturile de test afișate pe paginile de login (doar în modul demo)
app.get('/api/demo/accounts', (_req, res) => {
  const view = demoAccountsView();
  if (!view) return fail(res, 404, 'Indisponibil.');
  res.json(view);
});

ensureSeatedSeed();
for (const mount of [catalog, account, orders, resale, drops, wallet, ambassador, demand, assistant, squad, social, friends, memories, admin, invoicing, marketing, analytics, seatmaps, payouts, accreditations, locale, organizer, boxoffice, aftersale, orgtools, orgplus, series, mcp]) {
  app.use('/api', mount(ctx));
}
app.use(wellKnown()); // descoperirea OAuth pentru conectorii MCP (la rădăcina site-ului)
startInvoiceWorker();
startPayoutWorker(ctx);
startUpgradeWorker(ctx);
startCancellationWorker();
// după montarea rutelor (care creează vânzătorul demo cu bilete), apoi legătura cu magazinul demo
seedDemoAccounts();
seedOrgDemo();

app.use('/api', (_req, res) => fail(res, 404, 'Endpoint inexistent.'));

const DIST = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { maxAge: '1h', index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return fail(res, 400, 'JSON invalid.');
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, fields: err.fields });
  console.error(err);
  fail(res, 500, 'A apărut o eroare. Încearcă din nou.');
});

setInterval(() => expirePendingOrders(), 30_000).unref();

// Pe Vercel aplicația rulează ca funcție (vezi api/index.js), fără server propriu.
if (!process.env.VERCEL) {
  // backlog mai mare: rafala de conexiuni de la deschiderea sălii de așteptare nu mai e respinsă
  const server = app.listen({ port: PORT, backlog: 4096 }, () => {
    console.log(`🪐 NIBIRU API pornit pe http://localhost:${PORT}`);
  });
  server.keepAliveTimeout = 65_000;
}

export default app;

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    flushSync();
    process.exit(0);
  });
}
