// Anulare / amânare cu un click.
//
// Organizatorul alege: anulare sau amânare (cu data nouă), dacă oferă voucher (cu bonus, ex. +10%) și cât timp
// au clienții să aleagă. Pentru fiecare comandă cu bilete valide se creează un „caz”:
//   • anulare fără voucher → rambursare automată imediată, pentru toți;
//   • anulare cu voucher   → clientul alege rambursare sau voucher; după termen: rambursare;
//   • amânare              → biletele rămân valabile la data nouă; clientul poate cere rambursare (sau voucher)
//                            până la termen; după termen: păstrează biletul.
// Rambursarea: biletele se anulează (QR-ul nu mai trece la poartă), locul / stocul se eliberează (la amânare se
// poate revinde), banii se întorc pe card (în demo: simulat), factura se stornează în Încasăm, iar registrul
// organizatorului primește un rând negativ. Fiecare client primește notificare + email cu linkul de alegere.
import crypto from 'node:crypto';
import { store } from './store.js';
import { uid, shortCode } from './http.js';
import { JWT_SECRET } from './auth.js';
import { notify } from './orders.js';
import { queueMessage } from './marketing.js';
import { recordRefund } from './payouts.js';
import { getConfig, tool } from './invoicing.js';
import { notifyUpgradeAvailable } from './upgrades.js';
import { reverseForRefund } from './loyalty.js';

const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const DAY = 86_400_000;
const r2 = (n) => Math.round(n * 100) / 100;
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

export class CancelError extends Error {}

export const statusOf = (slug) => store.find('eventStatus', (s) => s.slug === slug);

/** Aplică anularea / amânarea peste lista de evenimente din catalog. */
export function applyEventStatus(list) {
  const all = store.all('eventStatus');
  if (!all.length) return list;
  const by = new Map(all.map((s) => [s.slug, s]));
  return list.map((e) => {
    const s = by.get(e.slug);
    if (!s) return e;
    const status = { type: s.type, message: s.message || null, deadline: s.deadline, originalStart: s.originalStart, voucher: s.voucher };
    if (s.type === 'cancel') return { ...e, cancelled: true, status };
    return { ...e, start: s.newStart, end: s.newEnd || s.newStart, time: s.newTime || e.time, postponed: true, status };
  });
}

const sig = (id) => crypto.createHmac('sha256', JWT_SECRET).update(`refund:${id}`).digest('base64url').slice(0, 16);
export const caseToken = (c) => `${c.id}.${sig(c.id)}`;
export function caseFromToken(token) {
  const [id, s] = String(token || '').split('.');
  return id && s === sig(id) ? store.find('refundCases', (c) => c.id === id) : null;
}

/** Cât a plătit clientul pe acest bilet (după reducere; plus upgrade-urile plătite). */
function ticketPaid(t, order) {
  if (t.paid !== undefined) return t.paid;
  const line = order?.lines?.[t.line];
  const disc = order?.discount?.perLine?.find((d) => d.line === t.line)?.amount || 0;
  const k = line && line.total > 0 ? (line.total - disc) / line.total : 1;
  return r2(t.faceValue * k + (t.upgradePaid || 0));
}

export function startCancellation({ event, type, newStart = null, newEnd = null, newTime = null, voucher = false, voucherBonus = 10, windowDays = 14, message = '', tenant = null, by = null }) {
  if (statusOf(event.slug)) throw new CancelError('Evenimentul are deja o anulare sau o amânare în curs.');
  if (!['cancel', 'postpone'].includes(type)) throw new CancelError('Tip invalid.');
  if (type === 'postpone' && (!/^\d{4}-\d{2}-\d{2}$/.test(newStart || '') || newStart <= new Date().toISOString().slice(0, 10))) throw new CancelError('Alege o dată nouă, în viitor.');
  const now = Date.now();
  const deadline = new Date(now + Math.max(1, Math.min(60, Number(windowDays) || 14)) * DAY).toISOString();
  const st = store.insert('eventStatus', {
    id: uid(), slug: event.slug, title: event.title, type, originalStart: event.start, originalEnd: event.end, originalTime: event.time,
    newStart, newEnd: newStart && event.end && event.end !== event.start ? addDays(newStart, daysBetween(event.start, event.end)) : newEnd || newStart, newTime: newTime || null,
    voucher: Boolean(voucher), voucherBonus: Math.max(0, Math.min(50, Number(voucherBonus) || 0)), tenant, windowDays, deadline, message: String(message || '').slice(0, 600), by, createdAt: new Date(now).toISOString(),
  });

  // biletele valide ale evenimentului, grupate pe comandă
  const tickets = store.filter('tickets', (t) => t.eventSlug === event.slug && ['valid', 'listed'].includes(t.status));
  if (type === 'postpone') {
    const delta = daysBetween(event.start, newStart);
    for (const t of tickets) {
      t.start = t.start ? addDays(t.start, delta) : newStart;
      if (t.dates) t.dates = t.dates.map((d) => addDays(d, delta));
    }
  }
  const byOrder = new Map();
  for (const t of tickets) {
    if (!byOrder.has(t.orderId)) byOrder.set(t.orderId, []);
    byOrder.get(t.orderId).push(t);
  }
  const cases = [];
  for (const [orderId, list] of byOrder) {
    const order = store.find('orders', (o) => o.id === orderId);
    const owner = list[0];
    const amount = r2(list.reduce((s, t) => s + ticketPaid(t, order), 0));
    const c = store.insert('refundCases', {
      id: uid(), statusId: st.id, eventSlug: event.slug, eventTitle: event.title, type, orderId, orderNumber: order?.number || null,
      email: owner.ownerEmail, userId: owner.ownerUserId || null, name: owner.ownerName, ticketIds: list.map((t) => t.id), tickets: list.length, amount,
      status: 'pending', defaultAction: type === 'cancel' ? 'refund' : 'keep', deadline, createdAt: new Date(now).toISOString(),
    });
    cases.push(c);
  }
  store.touch();

  const auto = type === 'cancel' && !voucher;
  return { status: st, cases, auto };
}

/** Comunicarea către clienți (după ce s-au creat cazurile). */
export async function announce(st, cases) {
  for (const c of cases) {
    const link = `${APP_URL}/anulare/${caseToken(c)}`;
    const when = st.type === 'postpone' ? `pe ${st.newStart}${st.newTime ? `, ${st.newTime}` : ''}` : '';
    const title = st.type === 'cancel' ? `${st.title} a fost anulat` : `${st.title} a fost amânat ${when}`;
    const choice =
      st.type === 'cancel'
        ? st.voucher
          ? `Alege până pe ${st.deadline.slice(0, 10)}: banii înapoi pe card (${c.amount} RON) sau voucher de ${r2(c.amount * (1 + st.voucherBonus / 100))} RON.`
          : `Îți returnăm automat ${c.amount} RON pe cardul folosit la plată.`
        : `Biletele tale rămân valabile la data nouă. Dacă nu poți ajunge, ceri rambursarea${st.voucher ? ' sau un voucher' : ''} până pe ${st.deadline.slice(0, 10)}.`;
    notify({ userId: c.userId, email: c.email }, title, choice, `/anulare/${caseToken(c)}`);
    await queueMessage({ campaignId: `event-${st.type}`, channel: 'email', to: c.email, name: c.name, subject: title, body: `Salut ${String(c.name || '').split(' ')[0] || ''}!\n\n${title}.${st.message ? `\n\n${st.message}` : ''}\n\n${choice}\n\nDetalii și opțiuni: ${link}`, link, transactional: true });
  }
}

function releaseTicket(t) {
  if (t.seatId) store.remove('seatSales', (s) => s.eventSlug === t.eventSlug && s.seatId === t.seatId && s.status === 'sold');
  else {
    const inv = store.find('inventory', (i) => i.id === `${t.eventSlug}:${t.tierId}`);
    if (inv) inv.sold = Math.max(0, inv.sold - 1);
  }
  const listing = store.find('resale', (l) => l.ticketId === t.id && l.status === 'active');
  if (listing) listing.status = 'cancelled';
}

async function stornoInvoice(order, c) {
  const inv = order?.invoice;
  if (!inv?.steps?.facturaId || !['issued', 'draft'].includes(inv.status)) return;
  if (Math.abs((order.total || 0) - c.amount) > 0.01) {
    c.invoice = { status: 'manual', note: 'Comanda conține și alte produse: storno parțial de făcut manual în Încasăm.' };
    return;
  }
  const cfg = getConfig(inv.issuer);
  if (!cfg?.enabled) return;
  try {
    const st = await tool(cfg, 'storneaza_factura', { factura_id: inv.steps.facturaId, emite: true });
    await tool(cfg, 'inregistreaza_restituire', { factura_storno_id: st.factura_id, metoda: 'card', referinta: c.refund?.ref });
    c.invoice = { status: 'storno', number: st.numar, linkPublic: st.link_public || null };
  } catch (e) {
    c.invoice = { status: 'error', error: e.message };
  }
  store.touch();
}

/** Aplică alegerea: refund | voucher | keep. */
export async function resolveCase(c, choice, by = 'client') {
  if (c.status !== 'pending') throw new CancelError('Ai ales deja pentru această comandă.');
  const st = store.find('eventStatus', (s) => s.id === c.statusId);
  const allowed = st.type === 'cancel' ? ['refund', ...(st.voucher ? ['voucher'] : [])] : ['keep', 'refund', ...(st.voucher ? ['voucher'] : [])];
  if (!allowed.includes(choice)) throw new CancelError('Opțiune indisponibilă.');
  const order = store.find('orders', (o) => o.id === c.orderId);
  const tickets = c.ticketIds.map((id) => store.find('tickets', (t) => t.id === id)).filter(Boolean);

  if (choice === 'keep') {
    Object.assign(c, { status: 'kept', resolvedAt: new Date().toISOString(), resolvedBy: by });
    store.touch();
    return c;
  }
  for (const t of tickets) {
    if (!['valid', 'listed'].includes(t.status)) continue;
    t.status = 'refunded';
    t.refundedAt = new Date().toISOString();
    releaseTicket(t);
  }
  if (choice === 'refund') {
    c.refund = { amount: c.amount, method: 'card', ref: `RF-${shortCode(8)}`, at: new Date().toISOString() };
    if (order) {
      order.refunds = [...(order.refunds || []), { caseId: c.id, eventSlug: c.eventSlug, ...c.refund }];
      // registrul: comanda inițială + upgrade-urile plătite separat
      const upgradeSum = tickets.reduce((s, t) => s + (t.upgradePaid || 0) + (t.exchangeOrderId ? t.exchangeDiff || 0 : 0), 0);
      recordRefund(order, c.eventSlug, r2(c.amount - upgradeSum));
      reverseForRefund(order, r2(c.amount - upgradeSum));
      for (const t of tickets.filter((x) => x.upgradeOrderId)) {
        const uo = store.find('orders', (o) => o.id === t.upgradeOrderId);
        if (uo) recordRefund(uo, c.eventSlug, t.upgradePaid);
      }
      // diferența plătită la schimbul de dată (comanda de schimb)
      for (const t of tickets.filter((x) => x.exchangeOrderId && x.exchangeDiff > 0)) {
        const xo = store.find('orders', (o) => o.id === t.exchangeOrderId);
        if (xo) recordRefund(xo, c.eventSlug, t.exchangeDiff);
      }
    }
    Object.assign(c, { status: 'refunded', resolvedAt: new Date().toISOString(), resolvedBy: by });
    store.touch();
    await stornoInvoice(order, c);
  } else {
    const value = r2(c.amount * (1 + (st.voucherBonus || 0) / 100));
    const code = `VOUCHER-${shortCode(6)}`;
    store.insert('promoCodes', {
      id: uid(), code, type: 'fixed', value, eventSlugs: [], tenant: st.tenant || null, minOrder: 0, maxUses: 1, perCustomer: 1, onlyEmail: c.email,
      validFrom: null, validTo: new Date(Date.now() + 365 * DAY).toISOString().slice(0, 10), active: true, uses: 0, revenue: 0, source: 'voucher', createdAt: new Date().toISOString(),
    });
    c.voucher = { code, value, validTo: new Date(Date.now() + 365 * DAY).toISOString().slice(0, 10) };
    Object.assign(c, { status: 'voucher', resolvedAt: new Date().toISOString(), resolvedBy: by });
    store.touch();
  }
  // la amânare, locurile eliberate se pot revinde → anunțăm deținătorii care pot face upgrade
  if (st.type === 'postpone') for (const tier of new Set(tickets.filter((t) => !t.seatId).map((t) => t.tierId))) notifyUpgradeAvailable(c.eventSlug, tier);
  notify({ userId: c.userId, email: c.email }, choice === 'refund' ? 'Rambursare trimisă' : 'Voucherul tău', choice === 'refund' ? `${c.amount} RON se întorc pe card în 3–5 zile lucrătoare (${c.refund.ref}).` : `Cod ${c.voucher.code}: ${c.voucher.value} RON, valabil până pe ${c.voucher.validTo}.`, `/anulare/${caseToken(c)}`);
  return c;
}

/** Rambursare automată pentru toți (anulare fără voucher) sau aplicarea opțiunii implicite după termen. */
export async function processAll(statusId, by = 'auto') {
  for (const c of store.filter('refundCases', (x) => x.statusId === statusId && x.status === 'pending')) {
    try {
      await resolveCase(c, c.defaultAction, by);
    } catch {
      /* deja procesat */
    }
  }
}

export async function cancellationTick(now = Date.now()) {
  const due = store.filter('refundCases', (c) => c.status === 'pending' && Date.parse(c.deadline) <= now);
  for (const c of due) {
    try {
      await resolveCase(c, c.defaultAction, 'auto');
    } catch {
      /* ignorat */
    }
  }
}

export function cancellationSummary(slug) {
  const st = statusOf(slug);
  if (!st) return null;
  const cases = store.filter('refundCases', (c) => c.statusId === st.id);
  const sum = (s) => r2(cases.filter((c) => c.status === s).reduce((t, c) => t + c.amount, 0));
  const count = (s) => cases.filter((c) => c.status === s).length;
  return {
    status: st,
    totals: { cases: cases.length, tickets: cases.reduce((t, c) => t + c.tickets, 0), pending: count('pending'), refunded: count('refunded'), voucher: count('voucher'), kept: count('kept'), refundedAmount: sum('refunded'), voucherAmount: sum('voucher'), pendingAmount: sum('pending') },
    recent: cases.slice(-30).reverse().map((c) => ({ id: c.id, name: c.name, email: c.email, orderNumber: c.orderNumber, tickets: c.tickets, amount: c.amount, status: c.status, resolvedBy: c.resolvedBy || null, voucher: c.voucher?.code || null, invoice: c.invoice || null })),
  };
}

export function startCancellationWorker() {
  setInterval(() => cancellationTick().catch(() => {}), 60_000).unref();
}
