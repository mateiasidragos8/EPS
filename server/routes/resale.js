// Revânzare oficială cu plafon de preț (valoarea nominală + 10%) și listă de așteptare cu cumpărare automată.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, uid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { voidAndReissue } from '../lib/tickets.js';
import { notify } from '../lib/orders.js';

export const RESALE_CAP = 1.1;
const RESERVE_MS = 15 * 60_000;

export default function resale() {
  const r = Router();

  const publicListing = (l) => ({ id: l.id, eventSlug: l.eventSlug, tierId: l.tierId, title: l.title, tierName: l.tierName, dates: l.dates, price: l.price, faceValue: l.faceValue, cap: l.cap, listedAt: l.listedAt, seller: l.sellerName, reservedUntil: l.reservedUntil || null });

  /** Transferă biletul: anulează codul vechi, emite unul nou pe numele cumpărătorului. */
  function executeBuy(listing, buyer, method) {
    const old = store.find('tickets', (t) => t.id === listing.ticketId);
    if (!old || old.status !== 'listed') throw Object.assign(new Error('Biletul nu mai este disponibil.'), { status: 409 });
    const order = store.insert('orders', {
      id: uid(),
      number: `NBR${Date.now().toString().slice(-7)}`,
      userId: buyer.id,
      status: 'paid',
      source: 'resale',
      customer: { email: buyer.email, firstName: buyer.firstName, lastName: buyer.lastName, phone: buyer.phone || '', country: 'România', city: '', county: '' },
      lines: [{ type: 'resale', title: listing.title, tierName: `${listing.tierName} · revânzare oficială`, qty: 1, unitPrice: listing.price, total: listing.price }],
      total: listing.price,
      dueNow: listing.price,
      paymentMethod: method,
      createdAt: new Date().toISOString(),
      paidAt: new Date().toISOString(),
      ticketIds: [],
    });
    const fresh = voidAndReissue(old, { userId: buyer.id, email: buyer.email, name: `${buyer.firstName} ${buyer.lastName}` }, order.id);
    order.ticketIds.push(fresh.id);
    Object.assign(listing, { status: 'sold', soldAt: new Date().toISOString(), buyerId: buyer.id, orderId: order.id });
    notify({ userId: listing.sellerId, email: listing.sellerEmail }, 'Biletul tău a fost vândut', `${listing.title} — ${listing.price} RON. Banii ajung pe card în 3–5 zile lucrătoare. Codul vechi a fost anulat.`, '/profil');
    notify({ userId: buyer.id }, 'Ai un bilet nou', `${listing.title} (${listing.tierName}). Biletul are un cod nou, emis pe numele tău.`, '/profil');
    store.touch();
    return order;
  }

  /** Când apare un bilet la revânzare, primul din lista de așteptare îl primește la preț corect. */
  function autoMatch(listing) {
    const queue = store
      .filter('waitlist', (w) => w.status === 'waiting' && w.eventSlug === listing.eventSlug && w.tierId === listing.tierId && w.maxPrice >= listing.price && w.userId !== listing.sellerId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const w of queue) {
      const user = store.find('users', (u) => u.id === w.userId);
      if (!user) continue;
      if (w.autoBuy && user.savedCard) {
        executeBuy(listing, user, `saved-card:${user.savedCard.token}`);
        Object.assign(w, { status: 'fulfilled', fulfilledAt: new Date().toISOString(), listingId: listing.id });
        notify({ userId: user.id }, 'Lista de așteptare: bilet cumpărat automat', `${listing.title} — ${listing.price} RON, cu cardul ${user.savedCard.brand} •••• ${user.savedCard.last4}.`, '/profil');
        return;
      }
      listing.reservedFor = user.id;
      listing.reservedUntil = new Date(Date.now() + RESERVE_MS).toISOString();
      Object.assign(w, { status: 'offered', listingId: listing.id, offeredAt: new Date().toISOString() });
      notify({ userId: user.id }, 'E rândul tău pe lista de așteptare', `Un bilet ${listing.tierName} la ${listing.title} e rezervat pentru tine 15 minute — ${listing.price} RON.`, `/revanzare?event=${listing.eventSlug}`);
      return;
    }
  }

  // Rezervările expirate trec la următorul din listă.
  setInterval(() => {
    const now = Date.now();
    for (const l of store.filter('resale', (x) => x.status === 'active' && x.reservedUntil && new Date(x.reservedUntil).getTime() < now)) {
      const w = store.find('waitlist', (x) => x.listingId === l.id && x.status === 'offered');
      if (w) w.status = 'missed';
      l.reservedFor = null;
      l.reservedUntil = null;
      autoMatch(l);
    }
  }, 15_000).unref();

  r.get('/resale', (req, res) => {
    const { event } = req.query;
    const list = store.filter('resale', (l) => l.status === 'active' && (!event || l.eventSlug === event)).sort((a, b) => a.price - b.price);
    res.json(list.map(publicListing));
  });

  r.post('/resale/list', requireUser, (req, res) => {
    const t = store.find('tickets', (x) => x.id === req.body?.ticketId);
    if (!t || (t.ownerUserId !== req.user.id && t.ownerEmail !== req.user.email)) return fail(res, 404, 'Biletul nu a fost găsit.');
    if (t.kind !== 'event') return fail(res, 400, 'Doar biletele la evenimente pot fi revândute.');
    if (t.status !== 'valid') return fail(res, 409, 'Biletul nu poate fi listat.');
    if (t.scans.length) return fail(res, 409, 'Biletul a fost deja folosit.');
    const cap = Math.floor(t.faceValue * RESALE_CAP * 100) / 100;
    const price = Math.round(Number(req.body?.price) * 100) / 100;
    if (!(price > 0) || price > cap) return fail(res, 422, `Prețul maxim permis este ${cap} RON (valoarea nominală + 10%).`, { price: `Maxim ${cap} RON` });
    t.status = 'listed';
    const listing = store.insert('resale', {
      id: uid(), ticketId: t.id, sellerId: req.user.id, sellerEmail: req.user.email, sellerName: `${req.user.firstName} ${req.user.lastName[0]}.`,
      eventSlug: t.eventSlug, tierId: t.tierId, title: t.title, tierName: t.tierName, dates: t.dates, price, faceValue: t.faceValue, cap,
      status: 'active', listedAt: new Date().toISOString(),
    });
    autoMatch(listing);
    res.status(201).json(publicListing(listing));
  });

  r.delete('/resale/:id', requireUser, (req, res) => {
    const l = store.find('resale', (x) => x.id === req.params.id);
    if (!l || l.sellerId !== req.user.id) return fail(res, 404, 'Listarea nu a fost găsită.');
    if (l.status !== 'active') return fail(res, 409, 'Listarea nu mai este activă.');
    l.status = 'cancelled';
    const t = store.find('tickets', (x) => x.id === l.ticketId);
    if (t && t.status === 'listed') t.status = 'valid';
    store.touch();
    res.json({ ok: true });
  });

  r.post('/resale/:id/buy', requireUser, (req, res) => {
    const l = store.find('resale', (x) => x.id === req.params.id);
    if (!l || l.status !== 'active') return fail(res, 409, 'Biletul nu mai este disponibil.');
    if (l.sellerId === req.user.id) return fail(res, 400, 'Nu-ți poți cumpăra propriul bilet.');
    if (l.reservedFor && l.reservedFor !== req.user.id && new Date(l.reservedUntil) > new Date()) return fail(res, 409, 'Biletul este rezervat temporar pentru cineva de pe lista de așteptare.');
    try {
      const order = executeBuy(l, req.user, 'card-demo');
      const w = store.find('waitlist', (x) => x.listingId === l.id && x.userId === req.user.id);
      if (w) w.status = 'fulfilled';
      res.json({ ok: true, orderId: order.id });
    } catch (e) {
      fail(res, e.status || 400, e.message);
    }
  });

  r.get('/me/resale', requireUser, (req, res) => {
    res.json(store.filter('resale', (l) => l.sellerId === req.user.id).sort((a, b) => b.listedAt.localeCompare(a.listedAt)).map((l) => ({ ...publicListing(l), status: l.status, ticketId: l.ticketId })));
  });

  // ------------------------------------------------------------------ listă de așteptare
  r.post('/waitlist', requireUser, (req, res) => {
    const { eventSlug, tierId } = req.body || {};
    const maxPrice = Number(req.body?.maxPrice);
    const autoBuy = Boolean(req.body?.autoBuy);
    if (!eventSlug || !tierId || !(maxPrice > 0)) return fail(res, 422, 'Alege evenimentul, categoria și prețul maxim.');
    if (autoBuy && !req.user.savedCard) return fail(res, 409, 'Pentru cumpărare automată salvează mai întâi un card în cont.', { needCard: true });
    if (store.find('waitlist', (w) => w.userId === req.user.id && w.eventSlug === eventSlug && w.tierId === tierId && w.status === 'waiting')) return fail(res, 409, 'Ești deja pe lista de așteptare.');
    const w = store.insert('waitlist', { id: uid(), userId: req.user.id, eventSlug, tierId, maxPrice, autoBuy, status: 'waiting', createdAt: new Date().toISOString() });
    const listing = store
      .filter('resale', (l) => l.status === 'active' && !l.reservedFor && l.eventSlug === eventSlug && l.tierId === tierId && l.price <= maxPrice && l.sellerId !== req.user.id)
      .sort((a, b) => a.price - b.price)[0];
    if (listing) autoMatch(listing);
    const position = store.filter('waitlist', (x) => x.status === 'waiting' && x.eventSlug === eventSlug && x.tierId === tierId && x.createdAt <= w.createdAt).length;
    res.status(201).json({ ...w, position: w.status === 'waiting' ? position : null });
  });

  r.get('/me/waitlist', requireUser, (req, res) => {
    const mine = store.filter('waitlist', (w) => w.userId === req.user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(mine.map((w) => ({ ...w, position: w.status === 'waiting' ? store.filter('waitlist', (x) => x.status === 'waiting' && x.eventSlug === w.eventSlug && x.tierId === w.tierId && x.createdAt <= w.createdAt).length : null })));
  });

  r.delete('/waitlist/:id', requireUser, (req, res) => {
    const w = store.find('waitlist', (x) => x.id === req.params.id && x.userId === req.user.id);
    if (!w) return fail(res, 404, 'Nu ești pe această listă.');
    w.status = 'left';
    store.touch();
    res.json({ ok: true });
  });

  return r;
}
