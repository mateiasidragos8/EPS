// Fidelizare între evenimente și organizatori.
//
// • Puncte: 1 punct / 1 RON cheltuit (fără creditul cashless), înmulțit cu nivelul; +50 la fiecare eveniment la
//   care participi (prima scanare la poartă). Se câștigă la orice organizator de pe platformă.
// • Niveluri (după punctele câștigate în total): Bronze → Silver (500) → Gold (2.000) → Platinum (5.000);
//   nivelurile mai mari primesc multiplicator de puncte, iar Gold și Platinum au prioritate la presale.
// • Folosire: la checkout, 1 punct = 0,05 RON, cel mult 20% din comandă. Reducerea e plătită de platformă
//   (organizatorul primește prețul întreg; în registru apare un cost „loyalty” al platformei).
// • La rambursare, punctele câștigate pe partea rambursată se retrag; la o comandă expirată, punctele folosite
//   revin în cont.
import { store } from './store.js';
import { uid } from './http.js';

export const POINT_VALUE = 0.05; // RON
export const MAX_SHARE = 0.2; // din totalul comenzii
export const CHECKIN_BONUS = 50;
export const LEVELS = [
  { id: 'bronze', name: 'Bronze', min: 0, mult: 1, perks: ['1 punct pentru fiecare leu cheltuit', '+50 puncte la fiecare eveniment la care participi'] },
  { id: 'silver', name: 'Silver', min: 500, mult: 1.1, perks: ['+10% puncte la fiecare comandă'] },
  { id: 'gold', name: 'Gold', min: 2000, mult: 1.25, perks: ['+25% puncte la fiecare comandă', 'Prioritate la presale (community early access)'] },
  { id: 'platinum', name: 'Platinum', min: 5000, mult: 1.5, perks: ['+50% puncte la fiecare comandă', 'Prioritate la presale (community early access)'] },
];
const round2 = (n) => Math.round(n * 100) / 100;
const isLocal = (email) => !email || /\.nibiru\.local$/.test(email);

export function account(email) {
  const e = String(email || '').toLowerCase();
  const tx = store.filter('loyaltyTx', (t) => t.email === e);
  const balance = tx.reduce((s, t) => s + t.points, 0);
  const lifetime = tx.filter((t) => ['earn', 'checkin'].includes(t.type)).reduce((s, t) => s + t.points, 0) + tx.filter((t) => t.type === 'reverse').reduce((s, t) => s + t.points, 0);
  let li = 0;
  for (let i = 0; i < LEVELS.length; i++) if (lifetime >= LEVELS[i].min) li = i;
  const level = LEVELS[li];
  const next = LEVELS[li + 1] || null;
  return { balance: Math.max(0, balance), value: round2(Math.max(0, balance) * POINT_VALUE), lifetime, level, next, toNext: next ? next.min - lifetime : 0, history: tx.slice(-20).reverse() };
}

function add(email, type, points, extra = {}) {
  if (!points) return null;
  return store.insert('loyaltyTx', { id: uid(), email: String(email).toLowerCase(), type, points: Math.round(points), at: new Date().toISOString(), ...extra });
}

function syncPerks(email) {
  const a = account(email);
  const u = store.find('users', (x) => x.email === String(email).toLowerCase());
  if (u && ['gold', 'platinum'].includes(a.level.id) && !u.presalePriority) {
    u.presalePriority = true;
    store.touch();
  }
}

/** Puncte câștigate pe o comandă plătită. Idempotent. */
export function earnFromOrder(order) {
  if (order.pointsEarned !== undefined || ['loadtest', 'seed', 'companion', 'exchange'].includes(order.source) || isLocal(order.customer?.email)) return;
  const eligible = order.lines.filter((l) => !(l.type === 'addon' && l.addonId === 'wallet-topup')).reduce((s, l) => s + l.total, 0) - (order.discount?.amount || 0) - (order.points?.value || 0);
  const lvl = account(order.customer.email).level;
  const pts = Math.floor(Math.max(0, eligible) * lvl.mult);
  order.pointsEarned = pts;
  order.pointsEligible = round2(Math.max(0, eligible));
  if (pts > 0) add(order.customer.email, 'earn', pts, { orderId: order.id, note: `Comanda ${order.number}` });
  syncPerks(order.customer.email);
}

/** +50 puncte la prima intrare la un eveniment (o dată pe eveniment și persoană). */
export function checkinBonus(ticket) {
  if (isLocal(ticket.ownerEmail) || ticket.kind !== 'event') return;
  const email = ticket.ownerEmail.toLowerCase();
  if (store.find('loyaltyTx', (t) => t.email === email && t.type === 'checkin' && t.eventSlug === ticket.eventSlug)) return;
  add(email, 'checkin', CHECKIN_BONUS, { eventSlug: ticket.eventSlug, note: `Ai fost la ${ticket.title}` });
  syncPerks(email);
}

/** La rambursare: se retrag punctele câștigate proporțional cu suma rambursată. */
export function reverseForRefund(order, amount) {
  if (!order?.pointsEarned || !order.pointsEligible) return;
  const pts = Math.floor(order.pointsEarned * Math.min(1, amount / order.pointsEligible));
  if (pts > 0) add(order.customer.email, 'reverse', -pts, { orderId: order.id, note: `Rambursare ${order.number}` });
}

/** Câte puncte se pot folosi pe un total dat. */
export function redeemable(email, total) {
  const a = account(email);
  const maxByShare = Math.floor((total * MAX_SHARE) / POINT_VALUE);
  const points = Math.max(0, Math.min(a.balance, maxByShare));
  return { points, value: round2(points * POINT_VALUE), balance: a.balance };
}

/** Rezervă punctele pe o comandă în așteptare (se retrag imediat; revin dacă expiră). */
export function holdPoints(order, email, points) {
  if (!points) return;
  add(email, 'redeem', -points, { orderId: order.id, note: `Folosite la comanda ${order.number}` });
}
export function releasePoints(order) {
  if (!order.points?.points || order.points.released) return;
  add(order.customer.email, 'release', order.points.points, { orderId: order.id, note: `Comanda ${order.number} a expirat: puncte returnate` });
  order.points.released = true;
}

// ------------------------------------------------------------------ recomandări
/** Evenimente recomandate: după categoriile, orașele și organizatorii de la care a mai cumpărat; altfel populare. */
export function recommendations(events, email, limit = 6) {
  const e = String(email || '').toLowerCase();
  const orders = e ? store.filter('orders', (o) => o.status === 'paid' && o.customer?.email === e) : [];
  const owned = new Set(orders.flatMap((o) => o.lines.map((l) => l.slug || l.quote?.festivalSlug)).filter(Boolean));
  const past = events.filter((x) => owned.has(x.slug));
  const cats = new Map();
  const cities = new Map();
  const orgs = new Map();
  for (const x of past) {
    cats.set(x.category, (cats.get(x.category) || 0) + 1);
    if (x.city) cities.set(x.city, (cities.get(x.city) || 0) + 1);
    if (x.org) orgs.set(x.org, x.title);
  }
  const today = new Date().toISOString().slice(0, 10);
  const popularity = (x) => {
    const inv = store.filter('inventory', (i) => i.id.startsWith(`${x.slug}:`));
    const cap = inv.reduce((s, i) => s + i.capacity, 0);
    return cap ? inv.reduce((s, i) => s + i.sold, 0) / cap : 0;
  };
  return events
    .filter((x) => x.end >= today && !x.cancelled && !owned.has(x.slug) && (!x.orgOnly || orgs.has(x.org)) && x.category !== 'center-stage')
    .map((x) => {
      let score = popularity(x);
      let reason = null;
      if (orgs.has(x.org)) {
        score += 4;
        reason = { key: 'org', value: orgs.get(x.org) };
      }
      if (cats.has(x.category)) {
        score += 2 + cats.get(x.category);
        reason = reason || { key: 'category', value: x.category };
      }
      if (x.city && cities.has(x.city)) {
        score += 2;
        reason = reason || { key: 'city', value: x.city };
      }
      if (x.featured) score += 0.5;
      return { x, score, reason: reason || { key: 'popular', value: null } };
    })
    .sort((a, b) => b.score - a.score || a.x.start.localeCompare(b.x.start))
    .slice(0, limit);
}
