// Crearea și onorarea comenzilor: bilete cu QR, vouchere pentru extra-uri, credit cashless,
// rezervări la experiențe, comisioane pentru ambasadori, notificări.
import { store } from './store.js';
import { uid, shortCode } from './http.js';
import { issueTicket } from './tickets.js';
import { commitInventory, holdInventory, releaseInventory, COMMISSION_RATE } from './pricing.js';
import { queueInvoice } from './invoicing.js';
import { sendServerPurchase } from './marketing.js';
import { recordPromoUse } from './promo.js';
import { commitSeats, releaseSeats } from './seatmaps.js';
import { recordSplit } from './payouts.js';
import { earnFromOrder, releasePoints } from './loyalty.js';

export function notify(target, title, body, link = null) {
  store.insert('notifications', {
    id: uid(),
    userId: target.userId || null,
    email: target.email || null,
    title,
    body,
    link,
    read: false,
    at: new Date().toISOString(),
  });
}

export function getWallet(owner) {
  const key = owner.userId || `email:${owner.email}`;
  let w = store.find('wallets', (x) => x.id === key);
  if (!w) w = store.insert('wallets', { id: key, email: owner.email, balance: 0, refunded: 0, createdAt: new Date().toISOString() });
  return w;
}

export function walletTx(w, type, amount, note, extra = {}) {
  w.balance = Math.round((w.balance + (type === 'spend' || type === 'refund' ? -amount : amount)) * 100) / 100;
  if (type === 'refund') w.refunded = Math.round((w.refunded + amount) * 100) / 100;
  store.insert('walletTx', { id: uid(), walletId: w.id, type, amount, note, at: new Date().toISOString(), ...extra });
}

const orderNumber = () => `NB${Date.now().toString().slice(-7)}${shortCode(2)}`;

export function createPendingOrder({ quote, customer, user, consents, installments, ref, tenant, billing = null, attribution = null, source = 'web', ttlMs = 15 * 60_000 }) {
  const payInInstallments = Boolean(installments && quote.plan);
  holdInventory(quote.holds);
  const order = store.insert('orders', {
    id: uid(),
    number: orderNumber(),
    userId: user?.id || null,
    status: 'pending',
    source,
    tenant: tenant || null,
    customer,
    marketing: Boolean(consents?.marketing),
    lines: quote.lines,
    holds: quote.holds,
    total: quote.total,
    installments: payInInstallments ? quote.plan : null,
    dueNow: payInInstallments ? quote.plan.down : quote.total,
    ref: ref || null,
    billing,
    attribution,
    promo: quote.promo || null,
    discount: quote.discount || null,
    points: quote.points || null,
    express: quote.express || null,
    seatHolds: quote.seatHolds || [],
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + ttlMs).toISOString(),
  });
  if (order.seatHolds.length) holdSeatsFor(order);
  return order;
}

function holdSeatsFor(order) {
  for (const h of order.seatHolds) {
    store.insert('seatSales', { id: uid(), eventSlug: h.eventSlug, seatId: h.seatId, orderId: order.id, status: 'held', holdUntil: order.expiresAt });
  }
}

/** Onorează o comandă plătită. Idempotent. */
export function fulfil(order, { paymentMethod = 'card-demo' } = {}) {
  if (order.status === 'paid') return order;
  const owner = { userId: order.userId, email: order.customer.email, name: `${order.customer.firstName} ${order.customer.lastName}`.trim() };
  const ticketIds = [];
  const push = (t) => ticketIds.push(t.id);

  order.lines.forEach((line, li) => {
    const base = { orderId: order.id, owner, line: li };
    switch (line.type) {
      case 'event':
        for (let i = 0; i < line.qty; i++)
          push(issueTicket({ ...base, eventSlug: line.slug, title: line.title, tierId: line.tierId, tierName: line.tierName, dates: line.date ? [line.date] : null, start: line.date || line.start, time: line.time, faceValue: line.unitPrice }));
        break;
      case 'seats':
        for (const s of line.seats) {
          const tk = issueTicket({ ...base, eventSlug: line.slug, title: line.title, tierId: s.sectionId, tierName: s.label, dates: null, start: line.start, time: line.time, faceValue: s.price });
          tk.seatId = s.seatId;
          push(tk);
        }
        break;
      case 'promenada':
        for (let i = 0; i < line.persons; i++)
          push(issueTicket({ ...base, kind: 'promenada', eventSlug: `promenada-${line.ticket}`, title: line.title, tierId: line.ticket, tierName: line.ticket === 'pick' ? `${line.days} ${line.days === 1 ? 'zi' : 'zile'}` : `Any-Day · ${line.days} ${line.days === 1 ? 'zi' : 'zile'}`, dates: line.dates || null, start: line.start, time: '17:00', faceValue: line.unitPrice * line.days }));
        break;
      case 'addon':
        if (line.addonId === 'wallet-topup') {
          walletTx(getWallet(owner), 'topup', line.amount, `Încărcare din comanda ${order.number}`, { orderId: order.id });
          break;
        }
        if (line.addonId === 'annual-pass') {
          const u = (order.userId && store.find('users', (x) => x.id === order.userId)) || store.find('users', (x) => x.email === order.customer.email);
          if (u) u.annualPass = true;
        }
        for (let i = 0; i < line.qty; i++)
          push(issueTicket({ ...base, kind: 'addon', eventSlug: line.addonId, title: line.title, tierId: line.addonId, tierName: line.tierName, dates: line.date ? [line.date] : null, start: line.start, time: '10:00', faceValue: line.unitPrice }));
        break;
      case 'experience':
        store.insert('experienceBookings', { id: uid(), experienceId: line.experienceId, date: line.date, slot: line.slot, qty: line.qty, orderId: order.id });
        for (let i = 0; i < line.qty; i++)
          push(issueTicket({ ...base, kind: 'experience', eventSlug: line.experienceId, title: line.title, tierId: line.slot, tierName: line.tierName, dates: [line.date], start: line.date, time: line.slot, faceValue: line.unitPrice }));
        break;
      case 'package': {
        const q = line.quote;
        for (let i = 0; i < q.persons; i++) {
          push(issueTicket({ ...base, eventSlug: q.festivalSlug, title: q.festival, tierId: q.tier.id, tierName: `${q.tier.name} · Journey`, start: q.start, time: '16:00', faceValue: q.tier.price }));
          push(issueTicket({ ...base, kind: 'addon', eventSlug: `transport-${q.transport.id}`, title: `Transport ${q.origin} → NIBIRU`, tierId: q.transport.id, tierName: q.transport.label, start: q.start, time: '08:00', faceValue: q.transport.price }));
        }
        if (q.accommodation.id !== 'none')
          push(issueTicket({ ...base, kind: 'addon', eventSlug: `cazare-${q.accommodation.id}`, title: 'Cazare Journey', tierId: q.accommodation.id, tierName: `${q.accommodation.label} · ${q.persons} pers.`, start: q.start, time: '14:00', faceValue: q.accommodation.perPersonPerNight * q.nights * q.persons }));
        break;
      }
      default:
        break;
    }
  });

  commitInventory(order.holds || []);
  commitSeats(order);

  // Comision ambasador (Fan Ambassador Network): 5% din bilete; nu se aplică pe propriul cod.
  if (order.ref) {
    const amb = store.find('users', (u) => u.ambassadorCode === order.ref);
    if (amb && amb.id !== order.userId && amb.email !== order.customer.email) {
      const base = order.lines.filter((l) => l.commissionable).reduce((s, l) => s + l.total, 0);
      if (base > 0) {
        const commission = Math.round(base * COMMISSION_RATE * 100) / 100;
        store.insert('referrals', { id: uid(), code: order.ref, ambassadorId: amb.id, orderId: order.id, base, commission, tickets: order.lines.filter((l) => l.commissionable).reduce((s, l) => s + (l.persons || l.qty), 0), status: 'confirmed', at: new Date().toISOString() });
        notify({ userId: amb.id }, 'Ai câștigat un comision', `${commission} RON din comanda ${order.number}.`, '/ambasador');
      }
    }
  }

  Object.assign(order, { status: 'paid', paidAt: new Date().toISOString(), paymentMethod, ticketIds });
  if (order.promo) recordPromoUse(order);
  recordSplit(order); // împărțirea banilor: organizator / comision platformă / taxe card / ambasador
  earnFromOrder(order); // puncte de fidelitate (la orice organizator)
  queueInvoice(order); // factura + e-Factura prin Încasăm, în fundal
  setImmediate(() => sendServerPurchase(order)); // Meta Conversions API, dacă e configurat
  store.touch();
  return order;
}

/** Comandă creată și plătită dintr-o bucată (drop-uri, asistent, squad, revânzare). */
export function createPaidOrder({ lines, customer, user, source, ref = null, paymentMethod = 'card-demo', holds = [], seatHolds = [], extra = {} }) {
  const order = store.insert('orders', {
    id: uid(),
    number: orderNumber(),
    userId: user?.id || null,
    status: 'pending',
    source,
    customer,
    lines,
    holds,
    total: lines.reduce((s, l) => s + l.total, 0),
    installments: null,
    dueNow: lines.reduce((s, l) => s + l.total, 0),
    ref,
    createdAt: new Date().toISOString(),
    ...extra,
  });
  if (holds.length) holdInventory(holds);
  if (seatHolds.length) {
    order.seatHolds = seatHolds;
    holdSeatsFor({ ...order, expiresAt: new Date(Date.now() + 60_000).toISOString() });
  }
  return fulfil(order, { paymentMethod });
}

/** Eliberează stocul comenzilor neplătite expirate. Rulează periodic. */
export function expirePendingOrders(now = Date.now()) {
  for (const o of store.all('orders')) {
    if (o.status === 'pending' && o.expiresAt && new Date(o.expiresAt).getTime() < now) {
      releaseInventory(o.holds || []);
      releaseSeats(o);
      releasePoints(o); // punctele folosite revin în cont
      o.status = 'expired';
      store.touch();
    }
  }
}

export const customerFromUser = (u) => ({ email: u.email, firstName: u.firstName, lastName: u.lastName, phone: u.phone || '', country: 'România', city: '', county: '' });
