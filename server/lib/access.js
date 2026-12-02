// Acces pentru persoanele cu dizabilități: bilet gratuit pentru însoțitor și informații de acces.
//
// Organizatorul activează pe eveniment biletul de însoțitor și alege verificarea:
//  • „gate” (recomandat): titularul declară că are certificat de încadrare în grad de handicap, primește
//    imediat biletul de însoțitor, iar certificatul se arată la intrare. Platforma nu stochează date de
//    sănătate; scannerul îi amintește controlorului să verifice documentul.
//  • „review”: titularul trimite numărul și valabilitatea certificatului, organizatorul aprobă. Datele
//    certificatului se șterg automat la 7 zile după eveniment (date sensibile, minimizare GDPR).
// Biletul de însoțitor e gratuit, ocupă un loc din capacitate (lângă titular, la locurile numerotate) și
// intră la poartă doar împreună cu titularul.
import { store } from './store.js';
import { uid } from './http.js';
import { inventory, availableOf } from './pricing.js';
import { createPaidOrder, notify } from './orders.js';
import { eventSeatmap, expandSeats, seatStatus, bestSeats } from './seatmaps.js';

const cfgId = (slug) => `access:${slug}`;
const DEFAULTS = { companion: false, mode: 'gate', quota: 20, info: '' };
export const MODES = { gate: 'Verificare la intrare', review: 'Aprobare de organizator' };

let eventsProvider = () => [];
export const setAccessEvents = (fn) => (eventsProvider = fn);
const eventOf = (slug) => eventsProvider().find((e) => e.slug === slug);

export class AccessError extends Error {}

export function accessConfig(slug) {
  return { ...DEFAULTS, ...(store.find('integrations', (x) => x.id === cfgId(slug)) || {}) };
}
export function saveAccessConfig(slug, patch) {
  let c = store.find('integrations', (x) => x.id === cfgId(slug));
  if (!c) c = store.insert('integrations', { id: cfgId(slug) });
  Object.assign(c, {
    companion: Boolean(patch.companion),
    mode: MODES[patch.mode] ? patch.mode : 'gate',
    quota: Math.max(1, Math.min(10_000, Math.floor(Number(patch.quota) || DEFAULTS.quota))),
    info: String(patch.info || '').trim().slice(0, 1000),
    updatedAt: new Date().toISOString(),
  });
  store.touch();
  return accessConfig(slug);
}

const companions = (slug) => store.filter('tickets', (t) => t.eventSlug === slug && t.companionOf && !['refunded', 'voided', 'exchanged'].includes(t.status));
const pending = (slug) => store.filter('accessRequests', (r) => r.eventSlug === slug && r.status === 'pending');

/** Ce vede cumpărătorul pe pagina evenimentului. */
export function publicAccess(slug) {
  const c = accessConfig(slug);
  if (!c.companion && !c.info) return null;
  const left = Math.max(0, c.quota - companions(slug).length - pending(slug).length);
  return { companion: c.companion, mode: c.mode, info: c.info, available: c.companion && left > 0 };
}

/** Starea pentru un bilet (în cont): poate cere însoțitor? are deja? */
export function companionState(t) {
  if (t.kind !== 'event' || t.companionOf || t.status !== 'valid') return null;
  const c = accessConfig(t.eventSlug);
  if (!c.companion) return null;
  const issued = store.find('tickets', (x) => x.companionOf === t.id && x.status === 'valid');
  if (issued) return { status: 'issued', ticketId: issued.id };
  const req = store.filter('accessRequests', (r) => r.ticketId === t.id).at(-1);
  if (req?.status === 'pending') return { status: 'pending', mode: c.mode };
  if (req?.status === 'rejected') return { status: 'rejected', note: req.note || null, mode: c.mode };
  return { status: 'available', mode: c.mode };
}

/** Un loc liber lângă titular (același rând), altfel cel mai bun loc liber din aceeași categorie. */
function seatNextTo(slug, map, seatId) {
  const { taken } = seatStatus(slug, map);
  const seats = expandSeats(map).filter((s) => !s.blocked && !taken.has(s.id));
  const own = expandSeats(map).find((s) => s.id === seatId);
  if (own) {
    const near = seats.filter((s) => s.sectionId === own.sectionId && s.row === own.row).sort((a, b) => Math.abs(a.n - own.n) - Math.abs(b.n - own.n));
    if (near[0] && Math.abs(near[0].n - own.n) === 1) return near[0];
    const sameCat = seats.filter((s) => s.categoryId === own.categoryId);
    if (near[0]) return near[0];
    if (sameCat[0]) return sameCat[0];
  }
  return bestSeats(slug, map, 1)[0] || null;
}

function issueCompanion(t, ev) {
  const map = eventSeatmap(ev.slug);
  const owner = { email: t.ownerEmail, firstName: (t.ownerName || '').split(' ')[0] || 'Titular', lastName: (t.ownerName || '').split(' ').slice(1).join(' ') || '-', phone: '', country: 'România', city: '', county: '' };
  const user = t.ownerUserId ? store.find('users', (u) => u.id === t.ownerUserId) : null;
  let order;
  if (map && t.seatId) {
    const seat = seatNextTo(ev.slug, map, t.seatId);
    if (!seat) throw new AccessError('Nu mai sunt locuri libere în sală pentru însoțitor. Contactează organizatorul.');
    order = createPaidOrder({
      lines: [{ type: 'seats', slug: ev.slug, title: ev.title, tierName: 'Însoțitor', seats: [{ seatId: seat.id, sectionId: seat.sectionId, label: `${seat.label} · Însoțitor`, price: 0 }], qty: 1, unitPrice: 0, total: 0, start: ev.start, time: ev.time, commissionable: false }],
      customer: owner, user, source: 'companion', paymentMethod: 'free', seatHolds: [{ eventSlug: ev.slug, seatId: seat.id }], extra: { tenant: ev.org || null, companionOf: t.id },
    });
  } else {
    const inv = inventory(ev, t.tierId);
    if (availableOf(inv) < 1) throw new AccessError('Categoria e sold out; organizatorul poate elibera un loc pentru însoțitor din portal.');
    order = createPaidOrder({
      lines: [{ type: 'event', slug: ev.slug, title: ev.title, tierId: t.tierId, tierName: `${t.tierName} · Însoțitor`, qty: 1, unitPrice: 0, total: 0, start: ev.start, time: ev.time, commissionable: false }],
      customer: owner, user, source: 'companion', paymentMethod: 'free', holds: [{ invId: inv.id, qty: 1 }], extra: { tenant: ev.org || null, companionOf: t.id },
    });
  }
  const ct = store.find('tickets', (x) => x.id === order.ticketIds[0]);
  ct.companionOf = t.id;
  ct.tierName = ct.tierName.includes('Însoțitor') ? ct.tierName : `${ct.tierName} · Însoțitor`;
  t.hasCompanion = ct.id;
  store.touch();
  notify({ userId: t.ownerUserId, email: t.ownerEmail }, 'Biletul de însoțitor e în cont', `${ev.title}: însoțitorul intră împreună cu tine. La intrare arată certificatul de încadrare în grad de handicap.`, '/profil');
  return ct;
}

/** Cererea titularului: emitere imediată („gate”) sau cerere spre aprobare („review”). */
export function requestCompanion({ ticket: t, declaration, certificate = '', validUntil = '' }) {
  const ev = eventOf(t.eventSlug);
  const c = accessConfig(t.eventSlug);
  if (!ev || !c.companion) throw new AccessError('Evenimentul nu oferă bilet de însoțitor.');
  if (ev.cancelled) throw new AccessError('Evenimentul a fost anulat.');
  const st = companionState(t);
  if (!st) throw new AccessError('Biletul nu permite însoțitor.');
  if (st.status === 'issued') throw new AccessError('Ai deja bilet de însoțitor pentru acest bilet.');
  if (st.status === 'pending') throw new AccessError('Cererea ta e deja la organizator.');
  if (!declaration) throw new AccessError('Confirmă declarația ca să continui.');
  if (companions(ev.slug).length + pending(ev.slug).length >= c.quota) throw new AccessError('S-au epuizat biletele de însoțitor la acest eveniment. Contactează organizatorul.');
  if (c.mode === 'gate') return { status: 'issued', ticket: issueCompanion(t, ev) };
  const cert = String(certificate || '').trim().slice(0, 60);
  if (cert.length < 3) throw new AccessError('Introdu numărul certificatului.');
  const r = store.insert('accessRequests', { id: uid(), eventSlug: ev.slug, eventEnd: ev.end || ev.start, ticketId: t.id, userId: t.ownerUserId, name: t.ownerName, email: t.ownerEmail, certificate: cert, validUntil: /^\d{4}-\d{2}-\d{2}$/.test(validUntil) ? validUntil : null, status: 'pending', createdAt: new Date().toISOString() });
  return { status: 'pending', requestId: r.id };
}

export function decideRequest(r, { approve, note = '' }) {
  if (r.status !== 'pending') throw new AccessError('Cererea a fost deja procesată.');
  const t = store.find('tickets', (x) => x.id === r.ticketId);
  if (!approve) {
    Object.assign(r, { status: 'rejected', note: String(note).slice(0, 300) || null, decidedAt: new Date().toISOString() });
    notify({ userId: r.userId, email: r.email }, 'Cererea de însoțitor nu a fost aprobată', note || 'Contactează organizatorul pentru detalii.', '/profil');
    store.touch();
    return { request: r };
  }
  if (!t || t.status !== 'valid') throw new AccessError('Biletul titularului nu mai este valabil.');
  const ct = issueCompanion(t, eventOf(r.eventSlug));
  Object.assign(r, { status: 'approved', companionTicketId: ct.id, decidedAt: new Date().toISOString() });
  store.touch();
  return { request: r, ticket: ct };
}

/** Lista pentru organizator. */
export function accessOverview(slug) {
  const c = accessConfig(slug);
  const list = companions(slug).map((ct) => {
    const main = store.find('tickets', (x) => x.id === ct.companionOf);
    return { id: ct.id, code: ct.code, holder: main?.ownerName || '', holderCode: main?.code || '', seat: ct.tierName, checkedIn: Boolean(ct.scans?.length), createdAt: ct.createdAt };
  });
  return {
    config: c,
    modes: MODES,
    stats: { issued: list.length, pending: pending(slug).length, left: Math.max(0, c.quota - list.length - pending(slug).length), checkedIn: list.filter((x) => x.checkedIn).length },
    requests: store.filter('accessRequests', (r) => r.eventSlug === slug).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100).map((r) => ({ id: r.id, name: r.name, email: r.email.replace(/^(.{2}).*(@.*)$/, '$1•••$2'), certificate: r.certificate, validUntil: r.validUntil, status: r.status, note: r.note || null, createdAt: r.createdAt })),
    companions: list,
  };
}

/** Datele certificatelor se șterg la 7 zile după eveniment. */
export function purgeAccessData(now = Date.now()) {
  let n = 0;
  for (const r of store.filter('accessRequests', (x) => x.certificate && x.eventEnd && Date.parse(`${x.eventEnd}T23:59:59`) + 7 * 86_400_000 < now)) {
    r.certificate = null;
    r.validUntil = null;
    r.purgedAt = new Date(now).toISOString();
    n++;
  }
  if (n) store.touch();
  return n;
}

/** Mesajul pentru controlorul de la poartă. */
export function gateNote(t) {
  if (t.companionOf) {
    const main = store.find('tickets', (x) => x.id === t.companionOf);
    return `Însoțitor: intră împreună cu titularul ${main?.ownerName || ''} (bilet ${main?.code || ''}).`;
  }
  if (t.hasCompanion && accessConfig(t.eventSlug).companion) return 'Titular cu însoțitor gratuit: verifică certificatul de încadrare în grad de handicap.';
  return null;
}
