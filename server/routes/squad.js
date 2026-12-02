// Squad Mode — rezervare în grup. Fiecare membru își introduce preferințele în privat;
// optimizatorul găsește varianta comună (aceeași cazare, același festival) care încape în bugetul
// fiecăruia, iar fiecare plătește individual. Pentru evenimente cu locuri: locuri alăturate pe bugete diferite.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid, shortCode } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { PACKAGE_ORIGINS, ACCOMMODATIONS, TRANSPORT_LABELS } from '../data/extras.js';
import { createPaidOrder, customerFromUser, notify } from '../lib/orders.js';
import { bestAdjacentSeats, seatMap, SEATED_SLUG } from '../lib/seats.js';

const HOLD_MS = 30 * 60_000;

function accShare(acc, members, nights) {
  if (!acc) return 0;
  // camerele/apartamentele se plătesc întregi și se împart egal între cei care stau
  const units = Math.ceil(members / acc.roomSize);
  return Math.round(((units * acc.roomSize * acc.perNight) / members) * nights);
}

/** Optimizatorul: încearcă fiecare variantă de cazare comună și alege pentru fiecare membru cel mai bun abonament + transport în buget. */
export function optimize(ev, members) {
  const nightsDefault = Math.max(1, Math.round((new Date(`${ev.end}T12:00:00`) - new Date(`${ev.start}T12:00:00`)) / 86_400_000) + 1);
  const options = [null, ...ACCOMMODATIONS];
  let best = null;
  for (const acc of options) {
    const stayers = members.filter((m) => m.prefs.accommodation !== 'none');
    const nights = Math.max(...members.map((m) => m.prefs.nights ?? nightsDefault), 1);
    const share = acc ? accShare(acc, Math.max(1, stayers.length), nights) : 0;
    let utility = 0;
    let total = 0;
    const plan = [];
    let feasible = true;
    for (const m of members) {
      const p = m.prefs;
      const origin = PACKAGE_ORIGINS.find((o) => o.id === p.origin) || PACKAGE_ORIGINS[0];
      const transports = Object.entries(origin.transport).filter(([k]) => !p.transport || p.transport === 'any' || p.transport === k);
      const tiers = ev.tiers.filter((t) => !t.needsDate);
      const myAcc = p.accommodation === 'none' ? 0 : share;
      let pick = null;
      for (const t of tiers) {
        for (const [mode, price] of transports.length ? transports : Object.entries(origin.transport)) {
          const cost = t.price + price + myAcc;
          if (cost > p.budget) continue;
          let u = 5;
          if (p.tier === t.id) u += 3;
          else if (p.tier === 'any') u += t.id === 'vip' ? 2 : 1;
          if (p.transport === mode) u += 2;
          if (acc && p.accommodation === acc.id) u += 3;
          else if (acc && p.accommodation !== 'none' && p.accommodation !== 'any') u -= 1;
          if (!acc && p.accommodation !== 'none' && p.accommodation !== 'any') u -= 3;
          u -= cost / Math.max(p.budget, 1); // preferă variantele mai ieftine la egalitate
          if (!pick || u > pick.u) pick = { u, tier: t, mode, transportPrice: price, cost };
        }
      }
      if (!pick) {
        feasible = false;
        plan.push({ memberId: m.id, name: m.name, feasible: false, budget: p.budget });
        continue;
      }
      utility += pick.u;
      total += pick.cost;
      plan.push({
        memberId: m.id,
        name: m.name,
        feasible: true,
        tier: { id: pick.tier.id, name: pick.tier.name, price: pick.tier.price },
        transport: { id: pick.mode, label: TRANSPORT_LABELS[pick.mode], price: pick.transportPrice, from: origin.name },
        accommodation: p.accommodation === 'none' ? 0 : share,
        total: pick.cost,
        underBudgetBy: p.budget - pick.cost,
      });
    }
    const candidate = { acc, nights, share, utility, total, plan, feasible };
    if (feasible && (!best || !best.feasible || utility > best.utility || (utility === best.utility && total < best.total))) best = candidate;
    if (!best) best = candidate;
  }
  const explain = best.feasible
    ? `${best.acc ? `${best.acc.name}, ${best.nights} ${best.nights === 1 ? 'noapte' : 'nopți'} — ${best.share} RON de persoană` : 'Fără cazare comună'}. Toți membrii încap în buget; ${best.plan.filter((p) => p.tier?.id === 'vip').length} merg pe VIP.`
    : `Nu există o variantă care să încapă în bugetul tuturor. ${best.plan.filter((p) => !p.feasible).map((p) => p.name).join(', ')} ar avea nevoie de un buget mai mare.`;
  return { feasible: best.feasible, accommodation: best.acc ? { id: best.acc.id, name: best.acc.name, nights: best.nights, perPerson: best.share } : null, members: best.plan, total: best.total, explain };
}

export default function squad(ctx) {
  const r = Router();

  const view = (s, user) => {
    const me = s.members.find((m) => m.userId === user.id);
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      eventSlug: s.eventSlug,
      event: ctx.events.find((e) => e.slug === s.eventSlug)?.title,
      seated: s.eventSlug === SEATED_SLUG,
      isOwner: s.ownerId === user.id,
      status: s.status,
      holdUntil: s.holdUntil,
      members: s.members.map((m) => ({ id: m.id, name: m.name, prefsSubmitted: Boolean(m.prefs), paid: Boolean(m.orderId), me: m.userId === user.id })),
      myPrefs: me?.prefs || null, // preferințele celorlalți nu sunt trimise niciodată
      plan: s.plan ? { ...s.plan, members: s.plan.members.map((p) => (p.memberId === me?.id ? p : { memberId: p.memberId, name: p.name, feasible: p.feasible })) } : null,
      seats: s.seats || null,
    };
  };

  const load = (req, res) => {
    const s = store.find('squads', (x) => x.code === String(req.params.code).toUpperCase());
    if (!s) fail(res, 404, 'Grupul nu a fost găsit.');
    return s;
  };

  r.get('/squads', requireUser, (req, res) => {
    res.json(store.filter('squads', (s) => s.members.some((m) => m.userId === req.user.id)).map((s) => view(s, req.user)));
  });

  r.post('/squads', requireUser, (req, res) => {
    const ev = ctx.events.find((e) => e.slug === req.body?.eventSlug && (e.category === 'festival' || e.slug === SEATED_SLUG));
    if (!ev) return fail(res, 422, 'Alege un festival sau un eveniment cu locuri numerotate.');
    const s = store.insert('squads', {
      id: uid(),
      code: shortCode(6),
      name: str(req.body?.name, 60) || `Gașca lui ${req.user.firstName}`,
      ownerId: req.user.id,
      eventSlug: ev.slug,
      status: 'collecting',
      members: [{ id: uid(), userId: req.user.id, name: `${req.user.firstName} ${req.user.lastName[0]}.`, prefs: null, orderId: null }],
      createdAt: new Date().toISOString(),
    });
    res.status(201).json(view(s, req.user));
  });

  r.get('/squads/:code', requireUser, (req, res) => {
    const s = load(req, res);
    if (s) res.json(view(s, req.user));
  });

  r.post('/squads/:code/join', requireUser, (req, res) => {
    const s = load(req, res);
    if (!s) return;
    if (s.members.length >= 10) return fail(res, 409, 'Grupul are deja 10 membri.');
    if (!s.members.some((m) => m.userId === req.user.id)) {
      s.members.push({ id: uid(), userId: req.user.id, name: `${req.user.firstName} ${req.user.lastName[0]}.`, prefs: null, orderId: null });
      s.plan = null;
      s.seats = null;
      s.status = 'collecting';
      store.touch();
      notify({ userId: s.ownerId }, 'Cineva a intrat în grup', `${req.user.firstName} s-a alăturat grupului „${s.name}”.`, `/squad/${s.code}`);
    }
    res.json(view(s, req.user));
  });

  r.put('/squads/:code/prefs', requireUser, (req, res) => {
    const s = load(req, res);
    if (!s) return;
    const m = s.members.find((x) => x.userId === req.user.id);
    if (!m) return fail(res, 403, 'Nu faci parte din grup.');
    const b = req.body || {};
    const budget = Number(b.budget);
    if (!(budget >= 50 && budget <= 20000)) return fail(res, 422, 'Bugetul trebuie să fie între 50 și 20.000 RON.');
    m.prefs = {
      budget,
      tier: ['any', 'general', 'vip'].includes(b.tier) ? b.tier : 'any',
      accommodation: ['any', 'none', ...ACCOMMODATIONS.map((a) => a.id)].includes(b.accommodation) ? b.accommodation : 'any',
      origin: PACKAGE_ORIGINS.some((o) => o.id === b.origin) ? b.origin : 'bucuresti',
      transport: ['any', 'train', 'bus', 'car', 'plane'].includes(b.transport) ? b.transport : 'any',
      nights: Math.max(0, Math.min(10, Number(b.nights) || 0)) || undefined,
      accessible: Boolean(b.accessible),
      maxSeatPrice: Number(b.maxSeatPrice) || budget,
    };
    s.plan = null;
    s.seats = null;
    s.status = 'collecting';
    store.touch();
    res.json(view(s, req.user));
  });

  r.post('/squads/:code/plan', requireUser, (req, res) => {
    const s = load(req, res);
    if (!s) return;
    if (s.ownerId !== req.user.id) return fail(res, 403, 'Doar organizatorul grupului poate genera planul.');
    const ready = s.members.filter((m) => m.prefs);
    if (ready.length < 2) return fail(res, 409, 'Ai nevoie de cel puțin 2 membri cu preferințele completate.');
    const ev = ctx.events.find((e) => e.slug === s.eventSlug);
    if (s.eventSlug === SEATED_SLUG) {
      const best = bestAdjacentSeats(ready.map((m) => ({ id: m.id, name: m.name, maxSeatPrice: m.prefs.maxSeatPrice || m.prefs.budget, accessible: m.prefs.accessible })));
      if (!best) return fail(res, 409, 'Nu am găsit locuri alăturate care să respecte toate bugetele. Încercați bugete mai mari sau un grup mai mic.');
      s.seats = best.assign.map((a) => ({ id: a.seat.id, label: a.seat.label, memberId: a.memberId, name: a.name, price: a.seat.price, accessible: a.seat.accessible }));
      s.plan = { feasible: true, explain: `Rândul ${best.row}, ${best.assign.length} locuri alăturate. Cine are buget mai mare stă la centru, toată lumea stă împreună.`, members: best.assign.map((a) => ({ memberId: a.memberId, name: a.name, feasible: true, seat: a.seat.id, seatLabel: a.seat.label, total: a.seat.price })), total: best.cost };
    } else {
      s.plan = optimize(ev, ready);
    }
    s.status = s.plan.feasible ? 'planned' : 'collecting';
    s.holdUntil = s.plan.feasible ? new Date(Date.now() + HOLD_MS).toISOString() : null;
    store.touch();
    if (s.plan.feasible) for (const m of ready) if (m.userId !== req.user.id) notify({ userId: m.userId }, 'Planul grupului e gata', `„${s.name}”: vezi partea ta și plătește individual (30 min).`, `/squad/${s.code}`);
    res.json(view(s, req.user));
  });

  r.get('/seatmap', (_req, res) => res.json({ eventSlug: SEATED_SLUG, rows: seatMap() }));

  r.post('/squads/:code/pay', requireUser, (req, res) => {
    const s = load(req, res);
    if (!s) return;
    const m = s.members.find((x) => x.userId === req.user.id);
    if (!m) return fail(res, 403, 'Nu faci parte din grup.');
    if (m.orderId) return fail(res, 409, 'Ai plătit deja partea ta.');
    if (s.status !== 'planned' || new Date(s.holdUntil) < new Date()) return fail(res, 409, 'Planul a expirat — organizatorul trebuie să-l genereze din nou.');
    const part = s.plan.members.find((p) => p.memberId === m.id);
    if (!part?.feasible) return fail(res, 409, 'Nu ai o parte în plan.');
    const ev = ctx.events.find((e) => e.slug === s.eventSlug);
    const lines = part.seat
      ? [{ type: 'seats', slug: ev.slug, title: ev.title, tierName: part.seatLabel || part.seat, seats: [{ seatId: part.seat, label: part.seatLabel || part.seat, price: part.total, sectionId: part.seat.split(':')[0] }], qty: 1, unitPrice: part.total, total: part.total, start: ev.start, time: ev.time, commissionable: true }]
      : [
          { type: 'event', slug: ev.slug, title: ev.title, tierId: part.tier.id, tierName: `${part.tier.name} · Squad`, date: null, start: ev.start, end: ev.end, time: ev.time, qty: 1, unitPrice: part.tier.price, total: part.tier.price, commissionable: true },
          { type: 'addon', addonId: `transport-${part.transport.id}`, title: `Transport ${part.transport.from} → NIBIRU`, tierName: part.transport.label, qty: 1, unitPrice: part.transport.price, total: part.transport.price, start: ev.start },
          ...(part.accommodation ? [{ type: 'addon', addonId: `cazare-${s.plan.accommodation.id}`, title: `Cazare ${s.plan.accommodation.name}`, tierName: `${s.plan.accommodation.nights} nopți · cotă parte`, qty: 1, unitPrice: part.accommodation, total: part.accommodation, start: ev.start }] : []),
        ];
    const order = createPaidOrder({ lines, customer: customerFromUser(req.user), user: req.user, source: 'squad', paymentMethod: req.user.savedCard ? `saved-card:${req.user.savedCard.token}` : 'card-demo', seatHolds: part.seat ? [{ eventSlug: ev.slug, seatId: part.seat }] : [], extra: { squadId: s.id } });
    m.orderId = order.id;
    if (s.members.filter((x) => x.prefs).every((x) => x.orderId)) s.status = 'done';
    store.touch();
    res.json({ ok: true, orderId: order.id, squad: view(s, req.user) });
  });

  return r;
}
