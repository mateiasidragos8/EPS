// Serii și turnee: același spectacol în mai multe date și orașe.
//
// O serie (`orgSeries`) ține ce e comun (titlu, descriere, artiști, categoriile de bilete, regula de schimb),
// iar fiecare reprezentație e un eveniment obișnuit (`orgEvents` cu `seriesSlug`), cu data, sala și stocul
// ei. Astfel vânzarea, check-in-ul, decontul, fazele de preț, coada și anulările merg pe fiecare
// reprezentație fără altă logică.
//
// Schimbul de dată: deținătorul unui bilet îl poate muta pe altă reprezentație din aceeași serie (aceeași
// categorie, dacă mai sunt locuri), până cu N ore înainte de reprezentația lui. Plătește taxa de schimb și
// diferența de preț dacă noua dată e mai scumpă; dacă e mai ieftină, diferența nu se returnează.
// Biletul vechi se anulează, cel nou are cod QR nou. Banii trec în decont de la o reprezentație la alta.
import { store } from './store.js';
import { uid } from './http.js';
import { inventory, availableOf } from './pricing.js';
import { issueTicket } from './tickets.js';
import { createPaidOrder, notify } from './orders.js';
import { eventSeatmap } from './seatmaps.js';

const r2 = (n) => Math.round(n * 100) / 100;
let eventsProvider = () => [];
export const setSeriesEvents = (fn) => (eventsProvider = fn);
const eventOf = (slug) => eventsProvider().find((e) => e.slug === slug);

export class SeriesError extends Error {}

export const EXCHANGE_DEFAULTS = { enabled: true, fee: 0, untilHours: 24 };
export const seriesBySlug = (slug) => store.find('orgSeries', (s) => s.slug === slug) || null;
export const exchangeRules = (series) => ({ ...EXCHANGE_DEFAULTS, ...(series?.exchange || {}) });

/** Reprezentațiile seriei (documentele din portal), în ordine cronologică. */
export const performanceDocs = (seriesSlug) =>
  store.filter('orgEvents', (e) => e.seriesSlug === seriesSlug).sort((a, b) => `${a.start} ${a.time}`.localeCompare(`${b.start} ${b.time}`));

const startsAt = (ev) => Date.parse(`${ev.start}T${/^\d{2}:\d{2}$/.test(ev.time || '') ? ev.time : '20:00'}:00`);

/** Vedere publică: reprezentațiile viitoare, publicate, cu prețul minim și disponibilitatea. */
export function publicSeries(slug, { now = Date.now() } = {}) {
  const s = seriesBySlug(slug);
  if (!s) return null;
  const today = new Date(now).toISOString().slice(0, 10);
  const shows = performanceDocs(slug)
    .filter((d) => d.status === 'published')
    .map((d) => eventOf(d.slug))
    .filter(Boolean)
    .filter((e) => (e.end || e.start) >= today)
    .map((e) => {
      const map = eventSeatmap(e.slug);
      const avail = map ? null : e.tiers.reduce((t, x) => t + availableOf(inventory(e, x.id)), 0);
      return {
        slug: e.slug,
        start: e.start,
        time: e.time,
        city: e.city,
        venue: e.subtitle?.split(' · ')[0] || '',
        priceFrom: map ? Math.min(...map.categories.map((c) => c.price)) : e.priceFrom,
        seated: Boolean(map),
        soldOut: avail === 0,
        fewLeft: avail !== null && avail > 0 && avail < 30,
        status: e.cancelled ? 'cancelled' : e.postponed ? 'postponed' : null,
      };
    });
  return {
    slug: s.slug,
    title: s.title,
    category: s.category,
    description: s.description,
    lineup: s.lineup || [],
    palette: s.palette,
    org: s.tenant,
    orgOnly: !s.marketplace,
    exchange: exchangeRules(s),
    cities: [...new Set(shows.map((x) => x.city))],
    performances: shows,
  };
}

// ------------------------------------------------------------------ schimbul de dată
/** Pe ce reprezentații se poate muta biletul (și cât costă). */
export function exchangeOptions(t) {
  const doc = store.find('orgEvents', (e) => e.slug === t.eventSlug);
  const series = doc?.seriesSlug ? seriesBySlug(doc.seriesSlug) : null;
  if (!series) return { allowed: false, reason: 'Biletul nu face parte dintr-o serie.' };
  const rules = exchangeRules(series);
  if (!rules.enabled) return { allowed: false, reason: 'Organizatorul nu permite schimbul de dată.' };
  if (t.status !== 'valid') return { allowed: false, reason: 'Biletul nu mai este valabil.' };
  if (t.seatId) return { allowed: false, reason: 'La locurile numerotate, schimbul se face la casa de bilete a organizatorului.' };
  if (t.companionOf) return { allowed: false, reason: 'Biletul de însoțitor se mută odată cu biletul titularului.' };
  const from = eventOf(t.eventSlug);
  if (!from) return { allowed: false, reason: 'Reprezentația nu mai există.' };
  if (Date.now() > startsAt(from) - rules.untilHours * 3_600_000) return { allowed: false, reason: `Schimbul e posibil până cu ${rules.untilHours} ore înainte de reprezentație.` };
  if (t.scans?.length) return { allowed: false, reason: 'Biletul a fost deja folosit la intrare.' };
  const paid = t.paid ?? t.faceValue;
  const options = performanceDocs(series.slug)
    .filter((d) => d.slug !== t.eventSlug && d.status === 'published')
    .map((d) => eventOf(d.slug))
    .filter((e) => e && !e.cancelled && startsAt(e) > Date.now() && !eventSeatmap(e.slug))
    .map((e) => {
      const tier = e.tiers.find((x) => x.id === t.tierId);
      if (!tier) return null;
      const available = availableOf(inventory(e, tier.id));
      const diff = r2(Math.max(0, tier.price - paid));
      return { slug: e.slug, start: e.start, time: e.time, city: e.city, venue: e.subtitle?.split(' · ')[0] || '', tierName: tier.name, price: tier.price, available, diff, fee: rules.fee, total: r2(diff + rules.fee) };
    })
    .filter(Boolean);
  return { allowed: true, rules, paid, series: { slug: series.slug, title: series.title }, options };
}

/** Mută biletul pe altă reprezentație. Întoarce biletul nou (și comanda, dacă s-a plătit ceva). */
export function performExchange({ ticket: t, toSlug, user = null, paymentMethod = 'card-demo' }) {
  const info = exchangeOptions(t);
  if (!info.allowed) throw new SeriesError(info.reason);
  const opt = info.options.find((o) => o.slug === toSlug);
  if (!opt) throw new SeriesError('Reprezentația aleasă nu e disponibilă pentru schimb.');
  if (opt.available < 1) throw new SeriesError(`Nu mai sunt locuri la ${opt.tierName} pe ${opt.start}.`);
  const from = eventOf(t.eventSlug);
  const to = eventOf(toSlug);
  const invTo = inventory(to, t.tierId);
  const owner = { userId: t.ownerUserId, email: t.ownerEmail, name: t.ownerName };
  let order = null;
  if (opt.total > 0) {
    const u = user || (t.ownerUserId && store.find('users', (x) => x.id === t.ownerUserId));
    order = createPaidOrder({
      lines: [{ type: 'exchange', slug: to.slug, title: to.title, tierName: `Schimb ${from.start} → ${to.start}${opt.fee ? ` (taxă ${opt.fee} RON)` : ''}`, qty: 1, unitPrice: opt.total, total: opt.total, start: to.start, commissionable: false }],
      customer: { email: t.ownerEmail, firstName: u?.firstName || (t.ownerName || '').split(' ')[0] || 'Client', lastName: u?.lastName || (t.ownerName || '').split(' ').slice(1).join(' '), phone: u?.phone || '', country: 'România', city: '', county: '' },
      user: u || null,
      source: 'exchange',
      paymentMethod,
      holds: [{ invId: invTo.id, qty: 1 }],
      extra: { tenant: to.org || null, exchangeOf: t.id },
    });
  } else {
    invTo.sold += 1;
  }
  const invFrom = store.find('inventory', (i) => i.id === `${from.slug}:${t.tierId}`);
  if (invFrom) invFrom.sold = Math.max(0, invFrom.sold - 1);

  // banii biletului trec în decont de la o reprezentație la alta (aceeași proporție de comision)
  const sales = store.filter('ledger', (x) => x.type === 'sale' && x.orderId === t.orderId && x.eventSlug === from.slug);
  const gross = sales.reduce((s, x) => s + x.gross, 0);
  if (gross > 0) {
    const k = Math.min(1, (t.faceValue || 0) / gross);
    const at = new Date().toISOString();
    for (const row of sales) {
      const part = { gross: r2(row.gross * k), fee: r2(row.fee * k), cardFee: r2(row.cardFee * k), commission: r2(row.commission * k), net: r2(row.net * k) };
      const common = { type: 'transfer', orderId: row.orderId, orderNumber: row.orderNumber, paidAt: at, payee: row.payee, ticketId: t.id, collected: row.collected };
      store.insert('ledger', { id: uid(), ...common, eventSlug: from.slug, eventTitle: row.eventTitle, eventEnd: row.eventEnd, gross: -part.gross, fee: -part.fee, cardFee: -part.cardFee, commission: -part.commission, net: -part.net, tickets: -1 });
      store.insert('ledger', { id: uid(), ...common, eventSlug: to.slug, eventTitle: to.title, eventEnd: `${to.end || to.start}T23:59:59`, ...part, tickets: 1 });
    }
  }

  const fresh = issueTicket({ orderId: t.orderId, owner, line: t.line, eventSlug: to.slug, title: to.title, tierId: t.tierId, tierName: t.tierName, dates: null, start: to.start, time: to.time, faceValue: Math.max(t.faceValue, opt.price), previousTicketId: t.id });
  fresh.paid = r2((t.paid ?? t.faceValue) + opt.diff);
  fresh.exchangeDiff = r2((t.exchangeDiff || 0) + opt.diff);
  if (order) fresh.exchangeOrderId = order.id;
  Object.assign(t, { status: 'exchanged', exchangedTo: fresh.id, voidedAt: new Date().toISOString() });
  // însoțitorul (dacă există) se mută odată cu titularul
  for (const c of store.filter('tickets', (x) => x.companionOf === t.id && x.status === 'valid')) {
    const ci = store.find('inventory', (i) => i.id === `${from.slug}:${c.tierId}`);
    if (ci) ci.sold = Math.max(0, ci.sold - 1);
    const cTo = inventory(to, c.tierId);
    cTo.sold += 1;
    const moved = issueTicket({ orderId: c.orderId, owner: { userId: c.ownerUserId, email: c.ownerEmail, name: c.ownerName }, line: c.line, eventSlug: to.slug, title: to.title, tierId: c.tierId, tierName: c.tierName, dates: null, start: to.start, time: to.time, faceValue: 0, previousTicketId: c.id });
    moved.companionOf = fresh.id;
    Object.assign(c, { status: 'exchanged', exchangedTo: moved.id, voidedAt: new Date().toISOString() });
  }
  store.touch();
  notify(owner, 'Biletul a fost mutat', `${to.title}: ${to.start}, ${to.city}. Biletul nou (cu QR nou) e în cont; cel vechi nu mai e valabil.`, '/profil');
  return { ticket: fresh, order, from: { slug: from.slug, start: from.start }, to: { slug: to.slug, start: to.start, city: to.city } };
}
