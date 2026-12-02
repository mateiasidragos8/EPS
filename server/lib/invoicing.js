// Facturare automată prin Încasăm (incasam.ro): factură + e-Factura (SPV ANAF) pentru fiecare comandă plătită.
//
// Integrarea folosește serverul MCP al Încasăm (POST {url}/api/mcp, JSON-RPC, „Authorization: Bearer inc_…”),
// deci nu necesită modificări în Încasăm. Fiecare organizator își conectează propria firmă din Încasăm
// (tokenul se creează acolo, în Setări → AI și MCP); fără configurare proprie se folosește firma platformei.
//
// Pașii pentru o comandă: client (căutat după email sau adăugat; firmă după CUI, cu date din registrul ANAF)
// → factură emisă (prețurile trimise fără TVA, cum cere Încasăm) → încasare pe card → opțional SPV și email.
// Totul rulează în fundal, cu reîncercări: checkout-ul și drop-urile nu așteaptă după Încasăm sau ANAF.
// Fiecare pas reușit se salvează pe comandă, așa că o reîncercare continuă de unde a rămas.
import { store } from './store.js';
import { mockMcp } from './incasam-mock.js';

const DEFAULTS = {
  enabled: false,
  url: process.env.INCASAM_URL || 'https://incasam.ro',
  token: '',
  autoIssue: true, // emite factura (altfel rămâne ciornă în Încasăm)
  autoSpv: false, // trimite în SPV (firma trebuie conectată la ANAF în Încasăm)
  sendEmail: false, // trimite factura pe email din Încasăm (PDF atașat)
  vatPayer: true,
  vatRates: { bilete: 21, extra: 21 }, // de confirmat cu contabilul: biletele la evenimente culturale pot avea cotă redusă
  excludeWalletTopup: true, // creditul cashless nu se facturează la încărcare (de regulă voucher multifuncțional)
};

const MAX_ATTEMPTS = 8;
const SOURCES_SKIPPED = new Set(['loadtest', 'seed', 'companion']); // biletele de însoțitor sunt gratuite

export class InvoiceError extends Error {
  constructor(message, { retry = false, limit = false } = {}) {
    super(message);
    this.retry = retry;
    this.limit = limit;
  }
}

// ------------------------------------------------------------------ configurare
const configId = (issuer) => `incasam:${issuer || 'platform'}`;

export function getConfig(issuer = 'platform') {
  const saved = store.find('integrations', (x) => x.id === configId(issuer));
  return saved ? { ...DEFAULTS, ...saved, vatRates: { ...DEFAULTS.vatRates, ...saved.vatRates } } : null;
}

export function publicConfig(issuer) {
  const c = getConfig(issuer) || { ...DEFAULTS, issuer, id: configId(issuer) };
  const { token, ...rest } = c;
  return { ...rest, issuer, hasToken: Boolean(token), tokenHint: token ? `${token.slice(0, 7)}…${token.slice(-4)}` : null, mock: c.url === 'mock' };
}

export function saveConfig(issuer, patch) {
  let c = store.find('integrations', (x) => x.id === configId(issuer));
  if (!c) c = store.insert('integrations', { id: configId(issuer), issuer, createdAt: new Date().toISOString() });
  const next = { ...patch };
  if (next.token === undefined || next.token === null || next.token === '') delete next.token; // tokenul gol nu îl șterge pe cel salvat
  Object.assign(c, next, { updatedAt: new Date().toISOString() });
  store.touch();
  return publicConfig(issuer);
}

/** Firma care facturează comanda: organizatorul (magazinul white label), altfel platforma. */
export function issuerFor(order) {
  const tenantCfg = order.tenant && getConfig(order.tenant);
  return tenantCfg?.enabled ? order.tenant : 'platform';
}

// ------------------------------------------------------------------ client MCP
let rpcId = 0;

export async function mcp(cfg, method, params = {}) {
  if (!cfg.token) throw new InvoiceError('Lipsește tokenul Încasăm (Setări → AI și MCP în Încasăm).');
  const body = { jsonrpc: '2.0', id: ++rpcId, method, params };
  if (cfg.url === 'mock') return unwrap(await mockMcp(cfg.token, body), method);
  let res;
  try {
    res = await fetch(`${cfg.url.replace(/\/+$/, '')}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${cfg.token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (e) {
    throw new InvoiceError(`Încasăm nu răspunde (${e.name === 'TimeoutError' ? 'timeout' : e.message}).`, { retry: true });
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) throw new InvoiceError('Token Încasăm invalid sau revocat.');
  if (res.status === 403) throw new InvoiceError(json.error || 'Firma din Încasăm nu are acces la MCP (verifică pachetul).');
  if (res.status === 429 || res.status >= 500) throw new InvoiceError(`Încasăm a răspuns ${res.status}.`, { retry: true });
  return unwrap(json, method);
}

function unwrap(json, method) {
  if (json.error) throw new InvoiceError(json.error.message || 'Eroare MCP');
  const r = json.result;
  if (method !== 'tools/call') return r;
  if (r?.isError) {
    const text = r.content?.[0]?.text || 'Eroare Încasăm';
    const limit = /Limita de/i.test(text);
    throw new InvoiceError(text, { retry: limit, limit });
  }
  if (r?.structuredContent) return r.structuredContent;
  try {
    return JSON.parse(r?.content?.[0]?.text || '{}');
  } catch {
    return {};
  }
}

export const tool = (cfg, name, args) => mcp(cfg, 'tools/call', { name, arguments: args });

/** Testează conexiunea: initialize (nu consumă din limita zilnică) + lista de unelte. */
export async function testConnection(cfg) {
  const init = await mcp(cfg, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'nibiru-ticketing', version: '1.0.0' } });
  const tools = await mcp(cfg, 'tools/list');
  const firm = /Firma: (.+?) \(CIF ([^)]+)\)/.exec(init?.instructions || '');
  const needed = ['cauta_clienti', 'adauga_client', 'creeaza_factura', 'inregistreaza_incasare', 'trimite_spv'];
  const names = (tools?.tools || []).map((t) => t.name);
  return { ok: true, server: init?.serverInfo?.title || init?.serverInfo?.name, company: firm ? { name: firm[1], cif: firm[2] } : null, missingTools: needed.filter((n) => !names.includes(n)) };
}

// ------------------------------------------------------------------ factura din comandă
const round4 = (n) => Math.round(n * 10_000) / 10_000;

function lineQty(l) {
  if (l.type === 'promenada' || l.type === 'package') return l.persons ?? l.quote?.persons ?? l.qty;
  return l.qty || 1;
}

/** Liniile facturii: prețurile din magazin includ TVA, Încasăm le vrea fără TVA. Reducerile promo devin reducere_procent. */
export function invoiceLines(order, cfg) {
  const discountFor = new Map((order.discount?.perLine || []).map((d) => [d.line, d.amount]));
  const out = [];
  order.lines.forEach((l, i) => {
    if (l.type === 'addon' && l.addonId === 'wallet-topup' && cfg.excludeWalletTopup) return;
    if (l.total <= 0) return;
    const qty = lineQty(l);
    const isTicket = ['event', 'promenada', 'package', 'seats', 'resale'].includes(l.type);
    const rate = cfg.vatPayer ? Number(isTicket ? cfg.vatRates.bilete : cfg.vatRates.extra) || 0 : 0;
    const unitGross = l.total / qty;
    const discount = discountFor.get(i) || 0;
    out.push({
      denumire: `${l.title}${l.tierName ? ` — ${l.tierName}` : ''}`.slice(0, 300),
      cantitate: qty,
      pret_unitar: round4(unitGross / (1 + rate / 100)),
      ...(cfg.vatPayer ? { cota_tva: rate } : {}),
      ...(discount > 0 ? { reducere_procent: Math.round((discount / l.total) * 10_000) / 100 } : {}),
    });
  });
  return out;
}

export function queueInvoice(order) {
  if (SOURCES_SKIPPED.has(order.source) || order.noInvoice) return;
  const issuer = issuerFor(order);
  const cfg = getConfig(issuer);
  if (!cfg?.enabled) return;
  order.invoice = { provider: 'incasam', issuer, status: 'queued', attempts: 0, steps: {}, queuedAt: new Date().toISOString(), nextAttemptAt: 0 };
  store.touch();
}

async function processInvoice(order) {
  const inv = order.invoice;
  const cfg = getConfig(inv.issuer);
  if (!cfg?.enabled) {
    Object.assign(inv, { status: 'skipped', error: 'Facturarea a fost dezactivată pentru această firmă.' });
    return;
  }
  inv.status = 'processing';
  inv.attempts++;
  const c = order.customer;
  const steps = inv.steps;

  // 1. clientul
  if (!steps.clientId) {
    if (order.billing?.type === 'company' && order.billing.cif) {
      const r = await tool(cfg, 'adauga_client', { cif: order.billing.cif, email: c.email, telefon: c.phone || undefined });
      steps.clientId = r.client_id;
    } else {
      const found = await tool(cfg, 'cauta_clienti', { text: c.email });
      const match = (found.clienti || []).find((x) => (x.email || '').toLowerCase() === c.email.toLowerCase());
      if (match) steps.clientId = match.client_id;
      else {
        const r = await tool(cfg, 'adauga_client', {
          nume: `${c.firstName} ${c.lastName}`.trim() || c.email,
          persoana_fizica: true,
          email: c.email,
          ...(c.phone ? { telefon: c.phone } : {}),
          ...(c.city ? { localitate: c.city } : {}),
          ...(c.county ? { judet: c.county } : {}),
          tara: 'RO',
        });
        steps.clientId = r.client_id;
      }
    }
    store.touch();
  }

  // 2. factura
  if (!steps.facturaId) {
    const linii = invoiceLines(order, cfg);
    if (!linii.length) {
      Object.assign(inv, { status: 'skipped', error: 'Comanda nu conține produse de facturat (ex. doar credit cashless).' });
      return;
    }
    const r = await tool(cfg, 'creeaza_factura', {
      client_id: steps.clientId,
      linii,
      emite: Boolean(cfg.autoIssue),
      mentiuni: `Comanda ${order.number} · NIBIRU Ticketing${order.installments ? ' · plată în rate' : ''}`,
    });
    Object.assign(steps, { facturaId: r.factura_id });
    Object.assign(inv, { number: r.numar, total: r.total, currency: r.moneda, linkPublic: r.link_public || null, state: r.stare, eFactura: r.e_factura || null });
    store.touch();
  }

  // 3. încasarea (doar pe facturi emise)
  if (cfg.autoIssue && !steps.paid) {
    const suma = order.installments ? order.dueNow : undefined; // fără sumă = tot restul de plată
    const r = await tool(cfg, 'inregistreaza_incasare', { factura_id: steps.facturaId, ...(suma ? { suma } : {}), metoda: 'card', referinta: order.number });
    steps.paid = true;
    Object.assign(inv, { paidAmount: r.incasat, remaining: r.rest_de_plata ?? null, linkPublic: r.link_public || inv.linkPublic });
    store.touch();
  }

  // 4. e-Factura (SPV)
  if (cfg.autoIssue && cfg.autoSpv && !steps.spv) {
    const r = await tool(cfg, 'trimite_spv', { factura_id: steps.facturaId });
    steps.spv = true;
    Object.assign(inv, { eFactura: r.e_factura || null, eFacturaMessage: r.e_factura_mesaj || null });
    store.touch();
  }

  // 5. email din Încasăm
  if (cfg.autoIssue && cfg.sendEmail && !steps.email) {
    await tool(cfg, 'trimite_email', { factura_id: steps.facturaId, catre: c.email });
    steps.email = true;
  }

  Object.assign(inv, { status: cfg.autoIssue ? 'issued' : 'draft', error: null, doneAt: new Date().toISOString() });
}

/** Verifică la ANAF facturile rămase „în prelucrare”. */
async function refreshSpv(order) {
  const cfg = getConfig(order.invoice.issuer);
  if (!cfg?.enabled) return;
  const r = await tool(cfg, 'verifica_spv', { factura_id: order.invoice.steps.facturaId });
  Object.assign(order.invoice, { eFactura: r.e_factura || null, eFacturaMessage: r.e_factura_mesaj || null, spvCheckedAt: new Date().toISOString() });
  store.touch();
}

// ------------------------------------------------------------------ coada din fundal
let running = false;

export async function invoiceTick(now = Date.now()) {
  if (running) return;
  running = true;
  try {
    const due = store.filter('orders', (o) => o.invoice && (o.invoice.status === 'queued' || o.invoice.status === 'retry') && (o.invoice.nextAttemptAt || 0) <= now).slice(0, 3);
    for (const order of due) {
      try {
        await processInvoice(order);
      } catch (e) {
        const inv = order.invoice;
        const retry = e instanceof InvoiceError ? e.retry : true;
        if (retry && inv.attempts < MAX_ATTEMPTS) {
          const tomorrow = new Date();
          tomorrow.setHours(24, 5, 0, 0);
          const delay = e.limit ? tomorrow.getTime() - now : Math.min(30 * 60_000, 2 ** inv.attempts * 10_000);
          Object.assign(inv, { status: 'retry', error: e.message, nextAttemptAt: now + delay });
        } else Object.assign(inv, { status: 'error', error: e.message });
      }
      store.touch();
    }
    // statusurile SPV în prelucrare: o verificare la cel mult 10 minute
    const pending = store.filter('orders', (o) => o.invoice?.steps?.spv && /prelucrare/i.test(o.invoice.eFactura || '') && now - new Date(o.invoice.spvCheckedAt || o.invoice.doneAt || 0).getTime() > 10 * 60_000).slice(0, 3);
    for (const order of pending) await refreshSpv(order).catch(() => {});
  } finally {
    running = false;
  }
}

export function retryInvoice(order) {
  if (!order.invoice) return queueInvoice(order);
  Object.assign(order.invoice, { status: 'queued', nextAttemptAt: 0, attempts: 0, error: null });
  store.touch();
}

export function startInvoiceWorker() {
  setInterval(() => invoiceTick().catch((e) => console.error('invoicing:', e.message)), 1500).unref();
}
