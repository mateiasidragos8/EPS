// Serii și turnee, biblioteca de săli, schimbul de dată și biletul de însoțitor.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str } from '../lib/http.js';
import { requireUser, requireAdmin } from '../lib/auth.js';
import { requireOrg, ORG_CATEGORIES } from '../lib/organizers.js';
import { insertEvent } from './organizer.js';
import { inventory } from '../lib/pricing.js';
import { eventSeatmap, expandSeats, seatStatus } from '../lib/seatmaps.js';
import { hallsFor, findHall, hallView, saveHall, mapFromHall, seedHalls } from '../lib/halls.js';
import { seriesBySlug, performanceDocs, publicSeries, exchangeOptions, performExchange, exchangeRules, setSeriesEvents, SeriesError, EXCHANGE_DEFAULTS } from '../lib/series.js';
import { accessConfig, saveAccessConfig, accessOverview, requestCompanion, decideRequest, publicAccess, purgeAccessData, setAccessEvents, AccessError } from '../lib/access.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const r2 = (n) => Math.round(n * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function parseTiers(list) {
  const tiers = (Array.isArray(list) ? list : []).slice(0, 12).map((t, i) => ({
    id: slugify(t.name).slice(0, 24) || `bilet-${i + 1}`,
    name: str(t.name, 50),
    price: Math.max(0, r2(Number(t.price) || 0)),
    capacity: Math.max(1, Math.min(200_000, Math.floor(Number(t.capacity) || 0))),
    perks: (Array.isArray(t.perks) ? t.perks : String(t.perks || '').split('\n')).map((p) => str(p, 80)).filter(Boolean).slice(0, 6),
  }));
  tiers.forEach((t, i) => {
    if (tiers.findIndex((x) => x.id === t.id) !== i) t.id = `${t.id}-${i + 1}`;
  });
  return tiers;
}

function parseExchange(x = {}) {
  return { enabled: x.enabled !== undefined ? Boolean(x.enabled) : EXCHANGE_DEFAULTS.enabled, fee: Math.max(0, Math.min(500, r2(Number(x.fee) || 0))), untilHours: Math.max(0, Math.min(720, Math.floor(Number(x.untilHours ?? EXCHANGE_DEFAULTS.untilHours)))) };
}

let ctxRef = null;
const eventOf = (slug) => ctxRef?.events.find((e) => e.slug === slug);

export const showStats = (slug) => {
  const ev = eventOf(slug);
  const map = eventSeatmap(slug);
  let sold = 0;
  let capacity = 0;
  if (map) {
    const seats = expandSeats(map).filter((s) => !s.blocked);
    const { taken, zones } = seatStatus(slug, map);
    const standing = map.sections.filter((s) => s.kind === 'standing');
    capacity = seats.length + standing.reduce((t, s) => t + (s.capacity || 0), 0);
    sold = [...taken.values()].filter((s) => s === 'sold').length + standing.reduce((t, s) => t + (s.capacity || 0) - (zones[s.id] ?? s.capacity), 0);
  } else if (ev) {
    for (const t of ev.tiers) {
      const inv = inventory(ev, t.id);
      sold += inv.sold;
      capacity += inv.capacity;
    }
  }
  const gross = store.filter('ledger', (x) => x.eventSlug === slug && ['sale', 'refund', 'transfer'].includes(x.type)).reduce((s, x) => s + x.gross, 0);
  return { sold, capacity, gross: r2(gross) };
};
export const seriesView = (s) => {
  const docs = performanceDocs(s.slug);
  const shows = docs.map((d) => {
    const ev = eventOf(d.slug);
    return { slug: d.slug, start: d.start, time: d.time, city: d.city, venueName: d.venueName, hallId: d.hallId || null, status: d.status, cancelled: Boolean(ev?.cancelled), postponed: Boolean(ev?.postponed), seated: Boolean(eventSeatmap(d.slug)), ...showStats(d.slug) };
  });
  return {
    ...s,
    exchange: exchangeRules(s),
    performances: shows,
    totals: { shows: shows.length, cities: [...new Set(shows.map((x) => x.city))].length, sold: shows.reduce((t, x) => t + x.sold, 0), capacity: shows.reduce((t, x) => t + x.capacity, 0), gross: r2(shows.reduce((t, x) => t + x.gross, 0)) },
    maps: store.filter('seatmaps', (m) => m.seriesSlug === s.slug).map((m) => ({ id: m.id, name: m.name, hallId: m.hallId })),
  };
};

/** Adaugă o reprezentație (eveniment) în serie. Întoarce documentul sau aruncă { status, message, fields }. */
export function addPerformance(tenant, s, p, publish) {
  const errors = {};
  if (!DATE.test(p.start || '')) errors.start = 'Data';
  else if (p.start < today()) errors.start = 'Data trebuie să fie în viitor';
  const hall = p.hallId ? findHall(p.hallId, tenant.slug) : null;
  if (p.hallId && !hall) errors.hallId = 'Sala nu există';
  const template = hall && /^Șablon/.test(hall.name);
  const venueName = str(p.venueName, 80) || (hall && !template ? hall.name : '');
  const city = str(p.city, 60) || (hall && hall.city !== 'Oricare' ? hall.city : '');
  if (!venueName) errors.venueName = 'Locația';
  if (!city) errors.city = 'Orașul';
  const seated = Boolean(p.seated && hall?.layout);
  if (!seated && !s.tiers.length) errors.tiers = 'Seria nu are bilete pe categorii';
  if (Object.keys(errors).length) throw Object.assign(new Error('Verifică reprezentația.'), { status: 422, fields: errors });
  const doc = insertEvent(
    tenant,
    {
      title: s.title, start: p.start, end: p.start, time: str(p.time, 20) || s.time || '20:00', venueName, city, category: s.category, description: s.description, lineup: s.lineup,
      palette: s.palette, seated: false, seatTemplate: null, tiers: seated ? [] : s.tiers.map((t) => ({ ...t, capacity: Math.max(1, Math.floor(Number(p.capacities?.[t.id]) || t.capacity)) })),
      marketplace: s.marketplace, installments: s.installments, seriesSlug: s.slug, hallId: hall?.id || null, tenant: tenant.slug,
    },
    publish,
  );
  if (seated) {
    // aceeași hartă (categoriile pictate o singură dată) pentru toate reprezentațiile din aceeași sală
    const map = store.find('seatmaps', (m) => m.seriesSlug === s.slug && m.hallId === hall.id) || mapFromHall(hall, { name: `${s.title} — ${venueName}`, categories: s.tiers.map((t) => ({ name: t.name, price: t.price })), tenant: tenant.slug, seriesSlug: s.slug });
    store.insert('eventSeatmaps', { eventSlug: doc.slug, seatmapId: map.id });
  }
  store.touch();
  return doc;
}


/** Creează seria + reprezentațiile. Aruncă { status, message, fields } la date invalide. */
export function createSeries(tenant, b, { publish = true } = {}) {
  const title = str(b.title, 100);
  const tiers = parseTiers(b.tiers);
  const shows = (Array.isArray(b.performances) ? b.performances : []).slice(0, 60);
  const errors = {};
  if (title.length < 3) errors.title = 'Numele spectacolului (minim 3 caractere)';
  if (tiers.some((t) => !t.name)) errors.tiers = 'Fiecare bilet are nevoie de un nume';
  if (!tiers.length && !shows.every((p) => p.seated)) errors.tiers = 'Adaugă cel puțin o categorie de bilet';
  if (!shows.length) errors.performances = 'Adaugă cel puțin o reprezentație';
  if (Object.keys(errors).length) throw Object.assign(new Error('Verifică seria.'), { status: 422, fields: errors });
  let slug = slugify(title).slice(0, 50) || 'serie';
  while (store.find('orgSeries', (x) => x.slug === slug)) slug = `${slug}-${Math.random().toString(36).slice(2, 5)}`;
  const palette = (Array.isArray(b.palette) ? b.palette : tenant.palette || []).filter((c) => HEX.test(c)).slice(0, 3);
  const series = store.insert('orgSeries', {
    slug, tenant: tenant.slug, title, category: ORG_CATEGORIES[b.category] ? b.category : 'teatru', description: str(b.description, 2000),
    lineup: (Array.isArray(b.lineup) ? b.lineup : String(b.lineup || '').split(',')).map((x) => str(x, 60)).filter(Boolean).slice(0, 30),
    palette: palette.length === 3 ? palette : ['#ff6a3d', '#ff2e88', '#7c5cff'], tiers, time: str(b.time, 20) || '20:00', marketplace: Boolean(b.marketplace), installments: Boolean(b.installments),
    exchange: parseExchange(b.exchange), source: b.source === 'ai' ? 'ai' : 'portal', createdAt: new Date().toISOString(),
  });
  const created = [];
  const failed = [];
  shows.forEach((p, i) => {
    try {
      created.push(addPerformance(tenant, series, p, publish).slug);
    } catch (e) {
      failed.push({ index: i, error: e.message, fields: e.fields });
    }
  });
  if (!created.length) {
    store.remove('orgSeries', (x) => x.slug === series.slug);
    throw Object.assign(new Error('Nicio reprezentație nu a putut fi creată.'), { status: 422, fields: { performances: failed } });
  }
  return { series, created, failed };
}

export default function series(ctx) {
  ctxRef = ctx;
  const r = Router();
  seedHalls();
  setSeriesEvents(() => ctx.events);
  setAccessEvents(() => ctx.events);
  setInterval(() => purgeAccessData(), 3_600_000).unref();
  const MANAGER = requireOrg('manager');

  // ------------------------------------------------------------------ biblioteca de săli
  // ?layout=1: cu geometria planului (pentru previzualizarea din biblioteca de săli)
  r.get('/org/:slug/halls', MANAGER, (req, res) => res.json({ halls: hallsFor(req.tenant.slug).map((h) => ({ ...hallView(h), ...(req.query.layout ? { layout: h.layout || null } : {}) })) }));
  r.post('/org/:slug/halls', MANAGER, (req, res) => {
    const b = req.body || {};
    const name = str(b.name, 80);
    const city = str(b.city, 60);
    if (name.length < 2 || city.length < 2) return fail(res, 422, 'Numele sălii și orașul sunt obligatorii.', { name: name ? null : 'Obligatoriu', city: city ? null : 'Obligatoriu' });
    const h = saveHall({ name, city, address: str(b.address, 120), capacity: Number(b.capacity) || 0, owner: req.tenant.slug });
    store.touch();
    res.status(201).json(hallView(h));
  });
  r.delete('/org/:slug/halls/:id', MANAGER, (req, res) => {
    const h = store.find('halls', (x) => x.id === req.params.id && x.owner === req.tenant.slug && !x.deleted);
    if (!h) return fail(res, 404, 'Poți șterge doar sălile tale.');
    h.deleted = true; // hărțile deja create din ea rămân (sunt copii)
    store.touch();
    res.json({ ok: true });
  });
  // organizatorul propune sala lui pentru biblioteca publică; platforma o verifică și o publică
  r.post('/org/:slug/halls/:id/propose', MANAGER, (req, res) => {
    const h = store.find('halls', (x) => x.id === req.params.id && x.owner === req.tenant.slug && !x.deleted);
    if (!h) return fail(res, 404, 'Sala nu există.');
    if (!h.layout) return fail(res, 422, 'Doar sălile cu plan de locuri pot intra în bibliotecă.');
    h.proposedAt = new Date().toISOString();
    store.touch();
    res.json(hallView(h));
  });
  r.get('/admin/halls', requireAdmin, (_req, res) => res.json({ halls: hallsFor().map((h) => ({ ...hallView(h), proposed: Boolean(h.proposedAt) && !h.public })) }));
  r.patch('/admin/halls/:id', requireAdmin, (req, res) => {
    const h = store.find('halls', (x) => x.id === req.params.id && !x.deleted);
    if (!h) return fail(res, 404, 'Sala nu există.');
    if ('public' in (req.body || {})) h.public = Boolean(req.body.public);
    if (req.body?.note !== undefined) h.note = str(req.body.note, 300);
    store.touch();
    res.json(hallView(h));
  });

  // ------------------------------------------------------------------ serii (portal)
  r.get('/org/:slug/series', MANAGER, (req, res) => res.json(store.filter('orgSeries', (s) => s.tenant === req.tenant.slug).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(seriesView)));
  r.post('/org/:slug/series', MANAGER, (req, res) => {
    try {
      const { series: s, failed } = createSeries(req.tenant, req.body || {}, { publish: req.body?.publish !== false });
      res.status(201).json({ ...seriesView(s), failed });
    } catch (e) {
      fail(res, e.status || 400, e.message, e.fields);
    }
  });
  const ownSeries = (req, res) => {
    const s = store.find('orgSeries', (x) => x.slug === req.params.s && x.tenant === req.tenant.slug);
    if (!s) fail(res, 404, 'Seria nu există.');
    return s;
  };
  r.get('/org/:slug/series/:s', MANAGER, (req, res) => {
    const s = ownSeries(req, res);
    if (s) res.json(seriesView(s));
  });
  r.put('/org/:slug/series/:s', MANAGER, (req, res) => {
    const s = ownSeries(req, res);
    if (!s) return;
    const b = req.body || {};
    // textele comune se schimbă pe toate reprezentațiile
    const patch = {};
    if (b.title !== undefined && str(b.title, 100).length >= 3) patch.title = str(b.title, 100);
    if (b.description !== undefined) patch.description = str(b.description, 2000);
    if (b.lineup !== undefined) patch.lineup = (Array.isArray(b.lineup) ? b.lineup : String(b.lineup || '').split(',')).map((x) => str(x, 60)).filter(Boolean).slice(0, 30);
    if (b.marketplace !== undefined) patch.marketplace = Boolean(b.marketplace);
    if (b.installments !== undefined) patch.installments = Boolean(b.installments);
    Object.assign(s, patch);
    if (b.exchange) s.exchange = parseExchange({ ...exchangeRules(s), ...b.exchange });
    for (const d of performanceDocs(s.slug)) Object.assign(d, patch);
    store.touch();
    res.json(seriesView(s));
  });
  r.post('/org/:slug/series/:s/performances', MANAGER, (req, res) => {
    const s = ownSeries(req, res);
    if (!s) return;
    try {
      const doc = addPerformance(req.tenant, s, req.body || {}, req.body?.publish !== false);
      res.status(201).json({ slug: doc.slug, series: seriesView(s) });
    } catch (e) {
      fail(res, e.status || 400, e.message, e.fields);
    }
  });

  // ------------------------------------------------------------------ public
  r.get('/series/:slug', (req, res) => {
    const s = publicSeries(req.params.slug);
    if (!s) return fail(res, 404, 'Seria nu a fost găsită.');
    res.json(s);
  });

  const myTicket = (req, res) => {
    const t = store.find('tickets', (x) => x.id === req.params.id && (x.ownerUserId === req.user.id || x.ownerEmail === req.user.email));
    if (!t) fail(res, 404, 'Biletul nu există.');
    return t;
  };
  r.get('/tickets/:id/exchange', requireUser, (req, res) => {
    const t = myTicket(req, res);
    if (t) res.json(exchangeOptions(t));
  });
  r.post('/tickets/:id/exchange', requireUser, (req, res) => {
    const t = myTicket(req, res);
    if (!t) return;
    try {
      const out = performExchange({ ticket: t, toSlug: str(req.body?.to, 100), user: req.user, paymentMethod: 'card-demo' });
      res.json({ ticketId: out.ticket.id, to: out.to, charged: out.order?.total || 0, orderNumber: out.order?.number || null });
    } catch (e) {
      if (e instanceof SeriesError) return fail(res, 409, e.message);
      throw e;
    }
  });

  r.get('/events/:slug/access', (req, res) => res.json(publicAccess(req.params.slug)));
  r.post('/tickets/:id/companion', requireUser, (req, res) => {
    const t = myTicket(req, res);
    if (!t) return;
    try {
      const out = requestCompanion({ ticket: t, declaration: Boolean(req.body?.declaration), certificate: req.body?.certificate, validUntil: req.body?.validUntil });
      res.status(out.status === 'issued' ? 201 : 202).json({ status: out.status, ticketId: out.ticket?.id || null, code: out.ticket?.code || null, seat: out.ticket?.tierName || null });
    } catch (e) {
      if (e instanceof AccessError) return fail(res, 409, e.message);
      throw e;
    }
  });

  // ------------------------------------------------------------------ acces (portal)
  const ownEvent = (req, res) => {
    if (!req.tenant.eventSlugs.includes(req.params.ev)) {
      fail(res, 404, 'Evenimentul nu aparține organizatorului.');
      return null;
    }
    return req.params.ev;
  };
  r.get('/org/:slug/events/:ev/access', MANAGER, (req, res) => {
    const slug = ownEvent(req, res);
    if (slug) res.json(accessOverview(slug));
  });
  r.put('/org/:slug/events/:ev/access', MANAGER, (req, res) => {
    const slug = ownEvent(req, res);
    if (!slug) return;
    saveAccessConfig(slug, { ...accessConfig(slug), ...(req.body || {}) });
    res.json(accessOverview(slug));
  });
  r.post('/org/:slug/events/:ev/access/requests/:id', MANAGER, (req, res) => {
    const slug = ownEvent(req, res);
    if (!slug) return;
    const rq = store.find('accessRequests', (x) => x.id === req.params.id && x.eventSlug === slug);
    if (!rq) return fail(res, 404, 'Cererea nu există.');
    try {
      decideRequest(rq, { approve: Boolean(req.body?.approve), note: str(req.body?.note, 300) });
      res.json(accessOverview(slug));
    } catch (e) {
      if (e instanceof AccessError) return fail(res, 409, e.message);
      throw e;
    }
  });

  return r;
}

