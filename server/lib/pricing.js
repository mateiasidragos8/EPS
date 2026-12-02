// Prețuri, stoc și coșul unificat (bilete, Promenadă, extra-uri, experiențe, pachete Journey).
// Serverul este sursa de adevăr pentru prețuri — clientul trimite doar intenția.
import { store } from './store.js';
import { HttpError } from './http.js';
import { ADDONS, PACKAGE_ORIGINS, ACCOMMODATIONS, TRANSPORT_LABELS, PACKAGE_DISCOUNT, PACKAGE_CAPACITY, EXPERIENCES } from '../data/extras.js';
import { applyPromo } from './promo.js';
import { eventSeatmap, expandSeats, seatStatus } from './seatmaps.js';

export const SEASON = { start: '2027-06-24', end: '2027-09-05', days: 74 };

// `until` = prima zi în care faza NU mai e activă (exclusiv).
export const PROMENADA_PHASES = [
  { id: 'early', label: 'Early Bird', until: '2026-12-01', pick: 10, any: 15 },
  { id: 'winter', label: 'Iarnă', until: '2027-02-01', pick: 15, any: 20 },
  { id: 'spring', label: 'Primăvară', until: '2027-05-01', pick: 20, any: 25 },
  { id: 'summer', label: 'Vară', until: '2027-07-24', pick: 25, any: 30 },
  { id: 'final', label: 'Preț final', until: null, pick: 35, any: 35 },
];

export const MAX_PER_ORDER = 10;
export const INSTALLMENT_DOWN = 10;
export const COMMISSION_RATE = 0.05;

const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const todayISO = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export function currentPhase(now = new Date()) {
  const today = todayISO(now);
  const idx = PROMENADA_PHASES.findIndex((p) => p.until === null || today < p.until);
  const phase = PROMENADA_PHASES[idx];
  const daysLeft = phase.until ? Math.ceil((parse(phase.until) - parse(today)) / 86_400_000) : null;
  return { ...phase, index: idx, daysLeft };
}

export function installmentPlan(total, eventStart, now = new Date()) {
  const start = parse(eventStart);
  const months = (start.getFullYear() - now.getFullYear()) * 12 + (start.getMonth() - now.getMonth()) - 1;
  const n = Math.max(1, Math.min(9, months));
  if (total <= INSTALLMENT_DOWN * 2 || months < 1) return null;
  const rate = Math.round(((total - INSTALLMENT_DOWN) / n) * 100) / 100;
  return { down: INSTALLMENT_DOWN, months: n, rate };
}

const inSeason = (d) => typeof d === 'string' && d >= SEASON.start && d <= SEASON.end;
const bad = (msg) => new HttpError(400, msg);

// ------------------------------------------------------------------ stoc
const DEFAULT_CAP = {
  festival: { general: 30000, vip: 2000, day: 10000 },
  arena: { general: 15000, vip: 800 },
  berarie: { general: 600, seat: 400, table: 50 },
  oras: { general: 300, vip: 40 },
  seated: { general: 112 },
};
// Rock Days VIP e sold-out în demo → listă de așteptare + revânzare oficială
const OVERRIDES = { 'rock-days-2027:vip': { capacity: 40, sold: 40 } };

export function inventory(ev, tierId) {
  const id = `${ev.slug}:${tierId}`;
  let inv = store.find('inventory', (i) => i.id === id);
  if (!inv) {
    const o = OVERRIDES[id];
    inv = store.insert('inventory', { id, capacity: o?.capacity ?? DEFAULT_CAP[ev.category]?.[tierId] ?? 1000, sold: o?.sold ?? 0, held: 0 });
  }
  return inv;
}

export const availableOf = (inv) => Math.max(0, inv.capacity - inv.sold - inv.held);

export function holdInventory(holds) {
  for (const h of holds) {
    const inv = store.find('inventory', (i) => i.id === h.invId);
    if (inv) inv.held += h.qty;
  }
  store.touch();
}
export function releaseInventory(holds) {
  for (const h of holds) {
    const inv = store.find('inventory', (i) => i.id === h.invId);
    if (inv) inv.held = Math.max(0, inv.held - h.qty);
  }
  store.touch();
}
export function commitInventory(holds) {
  for (const h of holds) {
    const inv = store.find('inventory', (i) => i.id === h.invId);
    if (inv) {
      inv.held = Math.max(0, inv.held - h.qty);
      inv.sold += h.qty;
    }
  }
  store.touch();
}

// ------------------------------------------------------------------ pachete
export function packageQuote(p, events) {
  const ev = events.find((e) => e.slug === p.festivalSlug && e.category === 'festival');
  if (!ev) throw bad('Alege un festival.');
  const tier = ev.tiers.find((t) => t.id === (p.tierId || 'general'));
  if (!tier || tier.needsDate) throw bad('Alege abonamentul General sau VIP.');
  const origin = PACKAGE_ORIGINS.find((o) => o.id === p.origin);
  if (!origin) throw bad('Alege orașul de plecare.');
  if (!(p.transport in origin.transport)) throw bad(`Din ${origin.name} nu avem ${TRANSPORT_LABELS[p.transport] || 'acest transport'}.`);
  const persons = Number(p.persons);
  const nights = Number(p.nights);
  if (!Number.isInteger(persons) || persons < 1 || persons > 10) throw bad('Pachetul este pentru 1–10 persoane.');
  if (!Number.isInteger(nights) || nights < 0 || nights > 10) throw bad('Alege între 0 și 10 nopți.');
  const festDays = Math.round((parse(ev.end) - parse(ev.start)) / 86_400_000) + 1;

  let transport = origin.transport[p.transport];
  if (p.transport === 'car') transport = 40 * festDays; // parcare pe zilele festivalului

  let accPerPerson = 0;
  let accLabel = 'Fără cazare';
  if (p.accommodation && p.accommodation !== 'none') {
    const acc = ACCOMMODATIONS.find((a) => a.id === p.accommodation);
    if (!acc) throw bad('Tip de cazare invalid.');
    if (nights < 1) throw bad('Alege cel puțin o noapte de cazare.');
    if (acc.id === 'apartment') {
      const whole = acc.perNight * acc.roomSize;
      accPerPerson = whole / Math.max(4, persons) * Math.ceil(persons / acc.roomSize);
    } else if (acc.roomSize > 1) {
      const rooms = Math.ceil(persons / acc.roomSize);
      accPerPerson = (rooms * acc.roomSize * acc.perNight) / persons;
    } else accPerPerson = acc.perNight;
    accPerPerson = Math.round(accPerPerson);
    accLabel = `${acc.name} · ${nights} ${nights === 1 ? 'noapte' : 'nopți'}`;
  }

  const perPerson = tier.price + transport + accPerPerson * nights;
  const subtotal = perPerson * persons;
  const discount = Math.round(subtotal * PACKAGE_DISCOUNT);
  return {
    festival: ev.title,
    festivalSlug: ev.slug,
    start: ev.start,
    end: ev.end,
    tier: { id: tier.id, name: tier.name, price: tier.price },
    origin: origin.name,
    transport: { id: p.transport, label: TRANSPORT_LABELS[p.transport], price: transport, hours: origin.hours[p.transport] },
    accommodation: { id: p.accommodation || 'none', label: accLabel, perPersonPerNight: accPerPerson },
    nights,
    persons,
    perPerson,
    subtotal,
    discount,
    total: subtotal - discount,
    capacityKey: `${ev.slug}:${origin.id}:${p.transport}`,
  };
}

// ------------------------------------------------------------------ experiențe
export function experienceBooked(expId, date, slot) {
  return store
    .filter('experienceBookings', (b) => b.experienceId === expId && b.date === date && b.slot === slot)
    .reduce((s, b) => s + b.qty, 0);
}

// ------------------------------------------------------------------ coș
/**
 * Recalculează coșul pe server.
 * @param items  itemii trimiși de client
 * @param ctx    { events, drops, now }
 */
export function priceCart(items, { events, drops, now = new Date(), promoCode = null, email = null }) {
  if (!Array.isArray(items) || items.length === 0) throw bad('Coșul este gol.');
  if (items.length > 25) throw bad('Prea multe produse în coș.');

  const phase = currentPhase(now);
  const lines = [];
  const holds = [];
  const seatHolds = [];
  let tickets = 0;

  for (const it of items) {
    switch (it?.type) {
      case 'event': {
        const ev = events.find((e) => e.slug === it.slug);
        if (!ev) throw bad('Eveniment inexistent.');
        if (ev.cancelled) throw bad('Evenimentul a fost anulat. Biletele nu se mai vând.');
        const tier = ev.tiers.find((t) => t.id === it.tierId);
        if (!tier) throw bad(`Categoria de bilet nu este disponibilă pentru ${ev.title}.`);
        const qty = Number(it.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > MAX_PER_ORDER) throw bad(`Poți cumpăra între 1 și ${MAX_PER_ORDER} bilete per categorie.`);
        const drop = drops?.activeFor(ev.slug, tier.id);
        if (drop) throw new HttpError(409, `${tier.name} se vinde acum prin coada virtuală.`, { dropId: drop.id });
        let date = null;
        if (tier.needsDate) {
          if (typeof it.date !== 'string' || it.date < ev.start || it.date > ev.end) throw bad(`Alege o zi validă pentru ${tier.name}.`);
          date = it.date;
        }
        const inv = inventory(ev, tier.id);
        const pending = holds.filter((h) => h.invId === inv.id).reduce((s, h) => s + h.qty, 0);
        if (availableOf(inv) < qty + pending) {
          throw new HttpError(409, availableOf(inv) === 0 ? `${ev.title} — ${tier.name}: sold out. Intră pe lista de așteptare sau caută în revânzarea oficială.` : `Mai sunt doar ${availableOf(inv)} bilete ${tier.name}.`, { soldOut: availableOf(inv) === 0, slug: ev.slug, tierId: tier.id });
        }
        holds.push({ invId: inv.id, qty });
        lines.push({
          type: 'event', slug: ev.slug, title: ev.title, tierId: tier.id, tierName: tier.name, date,
          start: ev.start, end: ev.end, time: ev.time, qty, unitPrice: tier.price, total: tier.price * qty,
          installmentsAllowed: Boolean(ev.installments), commissionable: true,
        });
        tickets += qty;
        break;
      }
      case 'promenada': {
        const persons = Number(it.persons);
        if (!Number.isInteger(persons) || persons < 1 || persons > MAX_PER_ORDER) throw bad(`Poți cumpăra pentru 1–${MAX_PER_ORDER} persoane per comandă.`);
        if (it.ticket === 'pick') {
          const dates = [...new Set(Array.isArray(it.dates) ? it.dates : [])].sort();
          if (dates.length < 1 || dates.length > 20 || !dates.every(inSeason)) throw bad('Alege cel puțin o zi din sezon (24 iunie – 5 septembrie).');
          lines.push({
            type: 'promenada', ticket: 'pick', title: 'Promenada NIBIRU — Alegi ziua',
            tierName: `${persons} pers. × ${dates.length} ${dates.length === 1 ? 'zi' : 'zile'}`,
            dates, persons, days: dates.length, qty: persons * dates.length, unitPrice: phase.pick,
            total: phase.pick * persons * dates.length, start: dates[0], installmentsAllowed: false, commissionable: true,
          });
          tickets += persons;
        } else if (it.ticket === 'any') {
          const days = Number(it.days);
          if (!Number.isInteger(days) || days < 1 || days > 20) throw bad('Alege între 1 și 20 de zile.');
          lines.push({
            type: 'promenada', ticket: 'any', title: 'Promenada NIBIRU — Any-Day',
            tierName: `${persons} pers. × ${days} ${days === 1 ? 'zi' : 'zile'}`,
            persons, days, qty: persons * days, unitPrice: phase.any, total: phase.any * persons * days,
            start: SEASON.start, installmentsAllowed: false, commissionable: true,
          });
          tickets += persons;
        } else throw bad('Tip de bilet Promenadă invalid.');
        break;
      }
      case 'addon': {
        const a = ADDONS.find((x) => x.id === it.addonId);
        if (!a) throw bad('Produs extra inexistent.');
        if (a.id === 'wallet-topup') {
          const amount = Number(it.amount);
          if (!Number.isInteger(amount) || amount < 10 || amount > 3000) throw bad('Încarcă între 10 și 3.000 RON.');
          lines.push({ type: 'addon', addonId: a.id, group: a.group, title: a.name, tierName: `${amount} RON credit`, qty: 1, amount, unitPrice: amount, total: amount, installmentsAllowed: false });
          break;
        }
        const qty = Number(it.qty || 1);
        if (!Number.isInteger(qty) || qty < 1 || qty > 10) throw bad('Cantitate invalidă.');
        if (a.id === 'annual-pass' && qty !== 1) throw bad('Pass-ul anual este nominal (1 bucată).');
        if (a.needsDate && !inSeason(it.date)) throw bad(`Alege o zi din sezon pentru ${a.name}.`);
        if (a.sizes && !a.sizes.includes(it.size)) throw bad(`Alege mărimea pentru ${a.name}.`);
        lines.push({
          type: 'addon', addonId: a.id, group: a.group, title: a.name,
          tierName: [it.size && `Mărime ${it.size}`, it.date].filter(Boolean).join(' · ') || a.group,
          date: a.needsDate ? it.date : null, size: it.size || null, qty, unitPrice: a.price, total: a.price * qty,
          start: a.needsDate ? it.date : SEASON.start, installmentsAllowed: false,
        });
        break;
      }
      case 'experience': {
        const x = EXPERIENCES.find((e) => e.id === it.experienceId);
        if (!x) throw bad('Experiență inexistentă.');
        if (!x.slots.includes(it.slot)) throw bad('Alege un interval orar.');
        const qty = Number(it.qty || 1);
        if (!Number.isInteger(qty) || qty < 1 || qty > 8) throw bad('Poți rezerva 1–8 locuri.');
        const evs = x.events ? events.filter((e) => x.events.includes(e.slug)) : null;
        const okDate = evs ? evs.some((e) => it.date >= e.start && it.date <= e.end) : inSeason(it.date);
        if (!okDate) throw bad(`Alege o zi în care ${x.title} este disponibil.`);
        const left = x.capacity - experienceBooked(x.id, it.date, it.slot);
        if (left < qty) throw new HttpError(409, left > 0 ? `Mai sunt ${left} locuri la ${it.slot}.` : `Intervalul ${it.slot} este complet.`);
        lines.push({
          type: 'experience', experienceId: x.id, title: x.title, tierName: `${it.date} · ${it.slot}`, date: it.date, slot: it.slot,
          qty, unitPrice: x.price, total: x.price * qty, start: it.date, installmentsAllowed: false,
        });
        break;
      }
      case 'package': {
        const q = packageQuote(it, events);
        const booked = store.filter('orders', (o) => o.status === 'paid').flatMap((o) => o.lines).filter((l) => l.type === 'package' && l.quote.capacityKey === q.capacityKey).reduce((s, l) => s + l.quote.persons, 0);
        if (booked + q.persons > PACKAGE_CAPACITY) throw new HttpError(409, 'Locurile de transport pentru acest pachet s-au epuizat.');
        const ev = events.find((e) => e.slug === q.festivalSlug);
        const inv = inventory(ev, q.tier.id);
        if (availableOf(inv) < q.persons) throw new HttpError(409, `${q.festival} — ${q.tier.name}: nu mai sunt suficiente bilete.`);
        holds.push({ invId: inv.id, qty: q.persons });
        lines.push({
          type: 'package', title: `Journey · ${q.festival}`, tierName: `${q.origin} · ${q.transport.label} · ${q.accommodation.label}`,
          quote: q, qty: q.persons, unitPrice: Math.round(q.total / q.persons), total: q.total, start: q.start,
          installmentsAllowed: true, commissionable: true,
        });
        tickets += q.persons;
        break;
      }
      case 'seats': {
        const ev = events.find((e) => e.slug === it.slug);
        const map = ev && eventSeatmap(ev.slug);
        if (!map) throw bad('Evenimentul nu are hartă de locuri.');
        if (ev.cancelled) throw bad('Evenimentul a fost anulat. Biletele nu se mai vând.');
        const ids = [...new Set(Array.isArray(it.seats) ? it.seats : [])];
        const zones = (Array.isArray(it.zones) ? it.zones : []).filter((z) => Number(z?.qty) > 0);
        if (!ids.length && !zones.length) throw bad('Alege cel puțin un loc.');
        if (ids.length + zones.reduce((s, z) => s + Number(z.qty), 0) > MAX_PER_ORDER) throw bad(`Poți cumpăra cel mult ${MAX_PER_ORDER} locuri per comandă.`);
        const all = new Map(expandSeats(map).map((s) => [s.id, s]));
        const { taken, zones: zoneLeft } = seatStatus(ev.slug, map);
        const cats = new Map(map.categories.map((c) => [c.id, c]));
        const seats = [];
        for (const id of ids) {
          const s = all.get(id);
          if (!s || s.blocked) throw bad('Unul dintre locurile alese nu există.');
          if (taken.has(id) || seatHolds.some((h) => h.seatId === id)) throw new HttpError(409, `Locul ${s.label} tocmai a fost luat. Alege altul.`, { seatTaken: id });
          seats.push({ seatId: id, label: s.label, price: s.price, sectionId: s.sectionId });
          seatHolds.push({ eventSlug: ev.slug, seatId: id });
        }
        for (const z of zones) {
          const zone = map.sections.find((x) => x.id === z.sectionId && x.kind === 'standing');
          const qty = Number(z.qty);
          if (!zone || !Number.isInteger(qty)) throw bad('Zonă invalidă.');
          if ((zoneLeft[zone.id] ?? 0) < qty) throw new HttpError(409, `${zone.name}: mai sunt ${zoneLeft[zone.id] ?? 0} locuri.`);
          const price = cats.get(zone.category)?.price ?? 0;
          for (let k = 0; k < qty; k++) seats.push({ seatId: `${zone.id}:GA`, label: `${zone.name} (în picioare)`, price, sectionId: zone.id });
          seatHolds.push({ eventSlug: ev.slug, seatId: `${zone.id}:GA`, qty });
        }
        const total = seats.reduce((s, x) => s + x.price, 0);
        lines.push({
          type: 'seats', slug: ev.slug, title: ev.title,
          tierName: seats.length <= 4 ? seats.map((s) => s.label.replace(/^.*?· /, '')).join(', ') : `${seats.length} locuri`,
          seats, qty: seats.length, unitPrice: Math.round((total / seats.length) * 100) / 100, total,
          start: ev.start, end: ev.end, time: ev.time, installmentsAllowed: false, commissionable: true,
        });
        tickets += seats.length;
        break;
      }
      default:
        throw bad('Produs invalid în coș.');
    }
  }

  const quote = { lines, total: lines.reduce((s, l) => s + l.total, 0), tickets, holds, seatHolds, phase: { id: phase.id, label: phase.label } };
  if (promoCode) applyPromo(quote, promoCode, { email, now });
  const installmentsAllowed = lines.every((l) => l.installmentsAllowed);
  const earliest = lines.map((l) => l.start).filter(Boolean).sort()[0];
  quote.plan = installmentsAllowed && earliest ? installmentPlan(quote.total, earliest, now) : null;
  return quote;
}
