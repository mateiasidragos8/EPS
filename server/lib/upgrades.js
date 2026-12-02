// Upgrade-uri după cumpărare.
//
// • Organizatorul activează upgrade-urile pe eveniment și definește trasee (ex. General → VIP) cu o taxă
//   opțională. Deținătorul plătește doar diferența de preț + taxa; biletul vechi se înlocuiește cu unul nou
//   (QR nou), stocul se mută dintr-o categorie în alta.
// • La evenimentele cu locuri numerotate: mutare pe un loc dintr-o categorie mai bună (cel mai bun loc liber).
// • Licitație pentru ultimele locuri: organizatorul rezervă N locuri din categoria țintă; deținătorii licitează
//   (cu cardul salvat); la final primii N câștigă și plătesc suma licitată, restul locurilor revin la vânzare.
// • Când se eliberează locuri mai bune (rambursări, amânări), deținătorii eligibili primesc notificare.
import { store } from './store.js';
import { uid } from './http.js';
import { createPaidOrder, notify } from './orders.js';
import { issueTicket } from './tickets.js';
import { inventory, availableOf } from './pricing.js';
import { eventSeatmap, expandSeats, seatStatus } from './seatmaps.js';

const r2 = (n) => Math.round(n * 100) / 100;
let eventsProvider = () => [];
export const setUpgradeEvents = (fn) => (eventsProvider = fn);
const eventOf = (slug) => eventsProvider().find((e) => e.slug === slug);

export class UpgradeError extends Error {}

const cfgId = (slug) => `upgrades:${slug}`;
export function upgradeConfig(slug) {
  return { enabled: false, paths: [], seatUpgrades: false, seatFee: 0, ...(store.find('integrations', (x) => x.id === cfgId(slug)) || {}) };
}
export function saveUpgradeConfig(slug, patch) {
  let c = store.find('integrations', (x) => x.id === cfgId(slug));
  if (!c) c = store.insert('integrations', { id: cfgId(slug) });
  const was = c.enabled;
  Object.assign(c, patch, { updatedAt: new Date().toISOString() });
  store.touch();
  if (!was && c.enabled) for (const p of c.paths || []) notifyUpgradeAvailable(slug, p.to);
  return upgradeConfig(slug);
}

const customerOf = (t, user) => {
  const u = user || (t.ownerUserId && store.find('users', (x) => x.id === t.ownerUserId));
  return { email: t.ownerEmail, firstName: u?.firstName || (t.ownerName || '').split(' ')[0] || 'Client', lastName: u?.lastName || (t.ownerName || '').split(' ').slice(1).join(' '), phone: u?.phone || '', country: 'România', city: '', county: '' };
};

function bestSeatInCategory(slug, map, categoryId) {
  const { taken } = seatStatus(slug, map);
  const free = expandSeats(map).filter((s) => s.categoryId === categoryId && !s.blocked && !taken.has(s.id));
  const width = (sid) => map.sections.find((x) => x.id === sid)?.seatsPerRow || 1;
  free.sort((a, b) => a.rowIndex - b.rowIndex || Math.abs(a.n - (width(a.sectionId) + 1) / 2) - Math.abs(b.n - (width(b.sectionId) + 1) / 2));
  return free[0] || null;
}

const auctionsFor = (slug, toTier) => store.filter('upgradeAuctions', (a) => a.slug === slug && a.status === 'open' && (!toTier || a.toTier === toTier));

/** Ofertele de upgrade pentru un bilet. */
export function offersFor(t) {
  const ev = eventOf(t.eventSlug);
  const out = { enabled: false, tiers: [], seats: [], auctions: [] };
  if (!ev || t.status !== 'valid' || t.kind !== 'event' || ev.cancelled || t.scans?.length) return out;
  const cfg = upgradeConfig(ev.slug);
  if (!cfg.enabled) return out;
  out.enabled = true;
  if (t.seatId) {
    const map = cfg.seatUpgrades && eventSeatmap(ev.slug);
    if (map) {
      const { taken } = seatStatus(ev.slug, map);
      const seats = expandSeats(map).filter((s) => !s.blocked && !taken.has(s.id));
      for (const c of map.categories.filter((x) => x.price > t.faceValue)) {
        const n = seats.filter((s) => s.categoryId === c.id).length;
        if (n) out.seats.push({ categoryId: c.id, name: c.name, color: c.color, price: r2(c.price - t.faceValue + (cfg.seatFee || 0)), available: n });
      }
    }
    return out;
  }
  for (const p of cfg.paths.filter((x) => x.from === t.tierId)) {
    const to = ev.tiers.find((x) => x.id === p.to);
    if (!to) continue;
    const reservedByAuction = auctionsFor(ev.slug, to.id).length > 0;
    const avail = availableOf(inventory(ev, to.id));
    if (avail > 0) out.tiers.push({ to: to.id, name: to.name, perks: to.perks || [], price: r2(Math.max(0, to.price - t.faceValue) + (p.fee || 0)), available: avail });
    for (const a of auctionsFor(ev.slug, to.id)) {
      const bids = store.filter('upgradeBids', (b) => b.auctionId === a.id).sort((x, y) => y.amount - x.amount || x.at.localeCompare(y.at));
      const mine = bids.find((b) => b.ticketId === t.id);
      const min = Math.max(a.minBid, r2(Math.max(0, to.price - t.faceValue)));
      const threshold = bids.length >= a.slots ? r2(bids[a.slots - 1].amount + 1) : min;
      out.auctions.push({ id: a.id, to: to.id, name: to.name, slots: a.slots, endsAt: a.endsAt, bids: bids.length, minBid: min, threshold: Math.max(threshold, min), myBid: mine?.amount || null, winning: mine ? bids.indexOf(mine) < a.slots : false });
    }
    if (reservedByAuction && !avail) continue;
  }
  return out;
}

/** Execută upgrade-ul: comandă pentru diferență, stocul se mută, bilet nou (QR nou), cel vechi devine „upgraded”. */
export function performUpgrade({ ticket: t, to, categoryId, user = null, amount = null, paymentMethod = 'card-demo', fromAuction = false }) {
  const ev = eventOf(t.eventSlug);
  if (!ev) throw new UpgradeError('Evenimentul nu mai există.');
  if (t.status !== 'valid') throw new UpgradeError('Biletul nu mai este valabil.');
  if (ev.cancelled) throw new UpgradeError('Evenimentul a fost anulat.');
  const cfg = upgradeConfig(ev.slug);
  if (!cfg.enabled && !fromAuction) throw new UpgradeError('Organizatorul nu oferă upgrade-uri la acest eveniment.');
  const owner = { userId: t.ownerUserId, email: t.ownerEmail, name: t.ownerName };

  let order;
  let fresh;
  if (categoryId) {
    const map = eventSeatmap(ev.slug);
    const cat = map?.categories.find((c) => c.id === categoryId);
    if (!cfg.seatUpgrades || !cat || !t.seatId || cat.price <= t.faceValue) throw new UpgradeError('Upgrade de loc indisponibil.');
    const seat = bestSeatInCategory(ev.slug, map, categoryId);
    if (!seat) throw new UpgradeError(`Nu mai sunt locuri libere la ${cat.name}.`);
    const price = amount ?? r2(seat.price - t.faceValue + (cfg.seatFee || 0));
    order = createPaidOrder({
      lines: [{ type: 'upgrade', slug: ev.slug, title: ev.title, tierName: `Upgrade loc → ${seat.label}`, qty: 1, unitPrice: price, total: price, start: ev.start, commissionable: false }],
      customer: customerOf(t, user), user, source: 'upgrade', paymentMethod, seatHolds: [{ eventSlug: ev.slug, seatId: seat.id }], extra: { tenant: ev.org || null, upgradeOf: t.id },
    });
    store.remove('seatSales', (s) => s.eventSlug === ev.slug && s.seatId === t.seatId && s.status === 'sold');
    fresh = issueTicket({ orderId: t.orderId, owner, line: t.line, eventSlug: ev.slug, title: t.title, tierId: seat.sectionId, tierName: seat.label, dates: t.dates, start: t.start, time: t.time, faceValue: seat.price, previousTicketId: t.id });
    fresh.seatId = seat.id;
    fresh.upgradePaid = r2((t.upgradePaid || 0) + price);
    fresh.upgradeOrderId = order.id;
  } else {
    const path = cfg.paths.find((p) => p.from === t.tierId && p.to === to);
    const target = ev.tiers.find((x) => x.id === to);
    if (!target || (!path && !fromAuction)) throw new UpgradeError('Upgrade indisponibil pentru acest bilet.');
    const inv = inventory(ev, to);
    if (availableOf(inv) < 1) throw new UpgradeError(`${target.name}: nu mai sunt locuri pentru upgrade.`);
    const price = amount ?? r2(Math.max(0, target.price - t.faceValue) + (path?.fee || 0));
    order = createPaidOrder({
      lines: [{ type: 'upgrade', slug: ev.slug, title: ev.title, tierName: `Upgrade ${t.tierName} → ${target.name}`, qty: 1, unitPrice: price, total: price, start: ev.start, commissionable: false }],
      customer: customerOf(t, user), user, source: 'upgrade', paymentMethod, holds: [{ invId: inv.id, qty: 1 }], extra: { tenant: ev.org || null, upgradeOf: t.id },
    });
    const old = store.find('inventory', (i) => i.id === `${ev.slug}:${t.tierId}`);
    if (old) old.sold = Math.max(0, old.sold - 1);
    fresh = issueTicket({ orderId: t.orderId, owner, line: t.line, eventSlug: ev.slug, title: t.title, tierId: target.id, tierName: target.name, dates: t.dates, start: t.start, time: t.time, faceValue: target.price, previousTicketId: t.id });
    fresh.upgradePaid = r2((t.upgradePaid || 0) + price);
    fresh.upgradeOrderId = order.id;
  }
  fresh.paid = r2((t.paid ?? t.faceValue) + (fresh.upgradePaid - (t.upgradePaid || 0)));
  Object.assign(t, { status: 'upgraded', upgradedTo: fresh.id, voidedAt: new Date().toISOString() });
  store.touch();
  notify(owner, 'Upgrade reușit', `${ev.title}: ${fresh.tierName}. Biletul nou (cu QR nou) e în cont.`, '/profil');
  return { order, ticket: fresh };
}

// ------------------------------------------------------------------ licitații
export function createAuction({ ev, toTier, slots, minBid, endsAt }) {
  const target = ev.tiers.find((x) => x.id === toTier);
  if (!target) throw new UpgradeError('Categoria țintă nu există.');
  const n = Math.max(1, Math.min(200, Number(slots) || 0));
  const inv = inventory(ev, toTier);
  if (availableOf(inv) < n) throw new UpgradeError(`Mai sunt doar ${availableOf(inv)} locuri ${target.name}.`);
  if (!(Date.parse(endsAt) > Date.now())) throw new UpgradeError('Alege o dată de final în viitor.');
  inv.held += n; // locurile licitate nu se mai vând separat
  const a = store.insert('upgradeAuctions', { id: uid(), slug: ev.slug, eventTitle: ev.title, toTier, toName: target.name, slots: n, minBid: Math.max(0, Number(minBid) || 0), endsAt: new Date(endsAt).toISOString(), status: 'open', createdAt: new Date().toISOString() });
  const cfg = upgradeConfig(ev.slug);
  for (const p of (cfg.paths || []).filter((x) => x.to === toTier)) notifyHolders(ev.slug, p.from, `Licitație: ultimele ${n} locuri ${target.name}`, `Licitează până pe ${a.endsAt.slice(0, 16).replace('T', ' ')} pentru upgrade la ${ev.title}.`);
  return a;
}

export function placeBid({ auction: a, ticket: t, user, amount }) {
  if (a.status !== 'open' || Date.parse(a.endsAt) <= Date.now()) throw new UpgradeError('Licitația s-a încheiat.');
  if (!user.savedCard) throw new UpgradeError('Pentru licitație ai nevoie de un card salvat în cont (se debitează doar dacă câștigi).');
  const offer = offersFor(t).auctions.find((x) => x.id === a.id);
  if (!offer) throw new UpgradeError('Biletul nu e eligibil pentru această licitație.');
  const value = r2(Number(amount));
  if (!(value >= offer.minBid)) throw new UpgradeError(`Oferta minimă este ${offer.minBid} RON.`);
  let b = store.find('upgradeBids', (x) => x.auctionId === a.id && x.ticketId === t.id);
  if (b && value <= b.amount) throw new UpgradeError('Poți doar să crești oferta.');
  if (b) Object.assign(b, { amount: value, at: new Date().toISOString() });
  else b = store.insert('upgradeBids', { id: uid(), auctionId: a.id, ticketId: t.id, userId: user.id, amount: value, at: new Date().toISOString(), status: 'open' });
  store.touch();
  return offersFor(t).auctions.find((x) => x.id === a.id);
}

export function settleAuction(a) {
  if (a.status !== 'open') return a;
  const ev = eventOf(a.slug);
  const inv = ev && inventory(ev, a.toTier);
  if (inv) inv.held = Math.max(0, inv.held - a.slots);
  const bids = store.filter('upgradeBids', (b) => b.auctionId === a.id).sort((x, y) => y.amount - x.amount || x.at.localeCompare(y.at));
  let won = 0;
  let revenue = 0;
  for (const b of bids) {
    const t = store.find('tickets', (x) => x.id === b.ticketId);
    const user = store.find('users', (x) => x.id === b.userId);
    if (won >= a.slots || !t || t.status !== 'valid') {
      b.status = 'lost';
      if (t) notify({ userId: b.userId, email: t.ownerEmail }, 'Licitația s-a încheiat', `${a.eventTitle}: oferta ta de ${b.amount} RON pentru ${a.toName} nu a intrat printre primele ${a.slots}. Nu ți-am debitat nimic.`, '/profil');
      continue;
    }
    try {
      performUpgrade({ ticket: t, to: a.toTier, user, amount: b.amount, paymentMethod: 'saved-card', fromAuction: true });
      b.status = 'won';
      won++;
      revenue += b.amount;
    } catch (e) {
      b.status = 'failed';
      b.error = e.message;
    }
  }
  Object.assign(a, { status: 'settled', settledAt: new Date().toISOString(), winners: won, revenue: r2(revenue), released: a.slots - won });
  store.touch();
  return a;
}

export function auctionTick(now = Date.now()) {
  for (const a of store.filter('upgradeAuctions', (x) => x.status === 'open' && Date.parse(x.endsAt) <= now)) settleAuction(a);
}

// ------------------------------------------------------------------ notificări
function notifyHolders(slug, tierId, title, body) {
  const holders = store.filter('tickets', (t) => t.eventSlug === slug && t.tierId === tierId && t.status === 'valid').slice(0, 500);
  const seen = new Set();
  for (const t of holders) {
    if (seen.has(t.ownerEmail)) continue;
    seen.add(t.ownerEmail);
    notify({ userId: t.ownerUserId, email: t.ownerEmail }, title, body, '/profil');
  }
}

/** S-au eliberat locuri în `tierId` → anunță deținătorii categoriilor de unde se poate face upgrade. */
export function notifyUpgradeAvailable(slug, tierId) {
  const cfg = upgradeConfig(slug);
  const ev = eventOf(slug);
  if (!cfg.enabled || !ev) return;
  const target = ev.tiers.find((x) => x.id === tierId);
  if (!target || availableOf(inventory(ev, tierId)) < 1) return;
  for (const p of cfg.paths.filter((x) => x.to === tierId)) notifyHolders(slug, p.from, `Upgrade disponibil: ${target.name}`, `${ev.title}: s-au eliberat locuri ${target.name}. Plătești doar diferența.`);
}

export function upgradeStats(slug) {
  const orders = store.filter('orders', (o) => o.source === 'upgrade' && o.status === 'paid' && o.lines[0]?.slug === slug);
  return { count: orders.length, revenue: r2(orders.reduce((s, o) => s + o.total, 0)) };
}

export function startUpgradeWorker(ctx) {
  setUpgradeEvents(() => ctx.events);
  setInterval(() => auctionTick(), 30_000).unref();
}
