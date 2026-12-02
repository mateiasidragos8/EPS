// Raportul final de decont pe eveniment (portal, PDF, asistentul AI prin MCP).
import { store } from './store.js';
import { account as payAccount, balance, maskIban, bankOf } from './payouts.js';
import { getConfig } from './invoicing.js';

const r2 = (n) => Math.round(n * 100) / 100;
export const CHANNEL = { web: 'Online', drop: 'Coadă virtuală', 'box-office': 'Casa de bilete', assistant: 'Asistent AI', squad: 'Squad Mode', upgrade: 'Upgrade-uri', resale: 'Revânzare', exchange: 'Schimb de dată', companion: 'Bilete de însoțitor' };
export const METHOD = { 'card-demo': 'Card online', card: 'Card online', 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay', cash: 'Numerar', terminal: 'Card la terminal (POS propriu)', free: 'Gratuit / invitație' };
export const TICKET_TYPES = new Set(['event', 'seats', 'promenada', 'package', 'resale']);

export const vatCfg = (tenant) => {
  const c = getConfig(tenant);
  return c?.enabled ? { source: 'organizer', vatPayer: c.vatPayer, ticketRate: c.vatPayer ? Number(c.vatRates.bilete) || 0 : 0, extraRate: c.vatPayer ? Number(c.vatRates.extra) || 0 : 0 } : { source: 'default', vatPayer: true, ticketRate: 21, extraRate: 21 };
};
export const lineSlug = (l) => l.slug || l.quote?.festivalSlug || null;

export function buildSettlement(tenant, slug, orgEvent) {
  const ev = orgEvent(slug);
  const vat = vatCfg(tenant.slug);
  const orders = store.filter('orders', (o) => o.status === 'paid' && !['loadtest', 'seed'].includes(o.source) && o.lines.some((l) => lineSlug(l) === slug));
  const tiers = new Map();
  const channels = new Map();
  const methods = new Map();
  let discounts = 0;
  let gross = 0;
  let tickets = 0;
  let comps = 0;
  let vatBase = 0;
  let vatAmount = 0;
  const invoices = { issued: 0, pending: 0, failed: 0, none: 0 };
  for (const o of orders) {
    const disc = new Map((o.discount?.perLine || []).map((d) => [d.line, d.amount]));
    let orderGross = 0;
    o.lines.forEach((l, i) => {
      if (lineSlug(l) !== slug) return;
      const net = r2(l.total - (disc.get(i) || 0));
      const qty = l.qty || l.persons || l.quote?.persons || 1;
      discounts += disc.get(i) || 0;
      const k = l.tierName || l.title;
      const t = tiers.get(k) || { name: k, qty: 0, gross: 0, unit: new Set() };
      t.qty += qty;
      t.gross += net;
      if (l.unitPrice != null) t.unit.add(l.unitPrice);
      tiers.set(k, t);
      if (TICKET_TYPES.has(l.type)) {
        tickets += qty;
        if (net <= 0) comps += qty;
      }
      const rate = TICKET_TYPES.has(l.type) ? vat.ticketRate : vat.extraRate;
      vatBase += net / (1 + rate / 100);
      vatAmount += net - net / (1 + rate / 100);
      orderGross += net;
    });
    gross += orderGross;
    const ch = channels.get(o.source || 'web') || { id: o.source || 'web', label: CHANNEL[o.source || 'web'] || o.source, orders: 0, gross: 0 };
    ch.orders++;
    ch.gross += orderGross;
    channels.set(ch.id, ch);
    const pm = o.paymentMethod || 'card-demo';
    const m = methods.get(pm) || { id: pm, label: METHOD[pm] || pm, orders: 0, gross: 0, collectedBy: ['cash', 'terminal'].includes(pm) ? 'organizator' : 'NIBIRU' };
    m.orders++;
    m.gross += orderGross;
    methods.set(pm, m);
    if (o.invoice?.number) invoices.issued++;
    else if (o.invoice?.status === 'error' || o.invoice?.status === 'failed') invoices.failed++;
    else if (o.invoice) invoices.pending++;
    else invoices.none++;
  }
  const ledger = store.filter('ledger', (x) => x.payee === tenant.slug && x.eventSlug === slug);
  const sales = ledger.filter((x) => x.type === 'sale');
  const refunds = ledger.filter((x) => x.type === 'refund');
  const transfers = ledger.filter((x) => x.type === 'transfer'); // bilete mutate între date (schimb)
  const sum = (rows, k) => r2(rows.reduce((s, x) => s + (x[k] || 0), 0));
  const b = balance(tenant.slug).events.find((e) => e.eventSlug === slug) || { net: 0, released: 0 };
  const payouts = store
    .filter('payouts', (p) => p.payee === tenant.slug && p.status !== 'failed')
    .map((p) => ({ number: p.number, createdAt: p.createdAt, status: p.status, line: (p.lines || []).find((l) => l.eventSlug === slug) }))
    .filter((p) => p.line)
    .map((p) => ({ number: p.number, createdAt: p.createdAt, status: p.status, amount: p.line.released, fee: p.line.releasedFee }));
  const paid = r2(payouts.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0));
  const inFlight = r2(payouts.filter((p) => p.status === 'processing').reduce((s, p) => s + p.amount, 0));
  const collectedByOrg = r2([...sales, ...refunds, ...transfers].filter((x) => x.collected === 'organizer').reduce((s, x) => s + x.gross, 0));
  const tix = store.filter('tickets', (t) => t.eventSlug === slug && !['resold', 'upgraded', 'exchanged'].includes(t.status));
  const acc = payAccount(tenant.slug);
  const today = new Date().toISOString().slice(0, 10);
  return {
    generatedAt: new Date().toISOString(),
    final: Boolean(ev && (ev.end || ev.start) < today),
    organizer: { slug: tenant.slug, name: tenant.name, legalName: acc.legalName || tenant.name, cui: acc.cui || null, iban: maskIban(acc.iban), bank: bankOf(acc.iban) },
    event: ev ? { slug, title: ev.title, start: ev.start, end: ev.end || ev.start, time: ev.time || null, venue: ev.venueName || ev.subtitle || '', city: ev.city || '', status: ev.status || 'published', cancelled: Boolean(ev.cancelled), postponed: Boolean(ev.postponed) } : { slug, title: slug },
    sales: {
      orders: orders.length,
      tickets,
      comps,
      gross: r2(gross),
      discounts: r2(discounts),
      byTier: [...tiers.values()].map((t) => ({ name: t.name, qty: t.qty, gross: r2(t.gross), unitPrices: [...t.unit].sort((a, b) => a - b) })).sort((a, b) => b.gross - a.gross),
      byChannel: [...channels.values()].map((c) => ({ ...c, gross: r2(c.gross) })).sort((a, b) => b.gross - a.gross),
      byMethod: [...methods.values()].map((m) => ({ ...m, gross: r2(m.gross) })).sort((a, b) => b.gross - a.gross),
    },
    attendance: { issued: tix.filter((t) => t.status !== 'refunded').length, checkedIn: tix.filter((t) => t.scans?.length).length, refunded: tix.filter((t) => t.status === 'refunded').length },
    vat: { ...vat, base: r2(vatBase), amount: r2(vatAmount), note: vat.source === 'default' ? 'Estimare la cota standard de 21%. Conectează Încasăm (Facturare) ca raportul să folosească cotele tale.' : null },
    settlement: {
      gross: sum(sales, 'gross'),
      refunds: r2(-sum(refunds, 'gross')),
      moved: sum(transfers, 'gross'),
      movedTickets: transfers.reduce((s, x) => s + (x.tickets || 0), 0),
      fee: r2(sum(sales, 'fee') + sum(refunds, 'fee') + sum(transfers, 'fee')),
      cardFee: r2(sum(sales, 'cardFee') + sum(transfers, 'cardFee')),
      commission: r2(sum(sales, 'commission') + sum(refunds, 'commission') + sum(transfers, 'commission')),
      collectedByOrganizer: collectedByOrg,
      net: r2(b.net),
      released: r2(b.released),
      paid,
      inFlight,
      remaining: r2(b.net - paid - inFlight),
    },
    payouts,
    invoices,
  };
}

