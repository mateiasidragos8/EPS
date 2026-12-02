import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, validate, str, uid, normalize } from '../lib/http.js';
import { SEASON, PROMENADA_PHASES, MAX_PER_ORDER, currentPhase, installmentPlan, inventory, availableOf, packageQuote, experienceBooked } from '../lib/pricing.js';
import { venues } from '../data/venues.js';
import { articles } from '../data/articles.js';
import { faq } from '../data/faq.js';
import { jobs } from '../data/jobs.js';
import { REFUND_POLICY } from '../lib/cashless.js';
import { resolveTenant, seedTenants, tenantView, isServedDomain } from '../lib/tenants.js';
import { eventSeatmap } from '../lib/seatmaps.js';
import { publicAccess } from '../lib/access.js';
import { ADDONS, PACKAGE_ORIGINS, ACCOMMODATIONS, TRANSPORT_LABELS, EXPERIENCES } from '../data/extras.js';

export default function catalog(ctx) {
  const r = Router();
  seedTenants();

  const summary = (e) => ({
    slug: e.slug,
    title: e.title,
    short: e.short,
    subtitle: e.subtitle,
    genre: e.genre,
    city: e.city || 'Costinești',
    category: e.category,
    categoryLabel: ctx.categories[e.category],
    venue: e.venue,
    start: e.start,
    end: e.end,
    time: e.time,
    priceFrom: e.priceFrom,
    includedInPromenada: Boolean(e.includedInPromenada),
    comingSoon: Boolean(e.comingSoon),
    featured: Boolean(e.featured),
    installments: Boolean(e.installments),
    plan: e.installments && e.priceFrom ? installmentPlan(e.priceFrom, e.start) : null,
    palette: e.palette,
    status: e.cancelled ? 'cancelled' : e.postponed ? 'postponed' : null,
    org: e.org || null,
    series: e.series || null,
    pricePhase: e.tiers?.find((t) => t.phase && t.price === e.priceFrom)?.phase?.name || null,
    recap: e.recap ? { start: e.recap.start, end: e.recap.end, attendance: e.recap.attendance, lineup: e.recap.lineup.slice(0, 6) } : undefined,
  });
  ctx.summary = summary;

  const scoped = (req) => {
    const t = resolveTenant(req);
    return t ? ctx.events.filter((e) => t.eventSlugs.includes(e.slug)) : ctx.events.filter((e) => !e.orgOnly);
  };

  r.get('/meta', (_req, res) => {
    res.json({
      season: SEASON,
      phases: PROMENADA_PHASES,
      currentPhase: currentPhase(),
      maxPerOrder: MAX_PER_ORDER,
      cashless: REFUND_POLICY,
      categories: ctx.categories,
      counts: { events: ctx.events.length },
    });
  });

  r.get('/tenant', (req, res) => {
    const t = resolveTenant(req);
    res.json({ tenant: t ? tenantView(t) : null });
  });

  // Pentru emiterea automată de certificate SSL (ex. Caddy on_demand_tls → ask). 200 doar pentru domeniile servite.
  r.get('/tls/allowed', (req, res) => (isServedDomain(req.query.domain) ? res.json({ ok: true }) : fail(res, 404, 'Domeniu necunoscut.')));

  r.get('/events', (req, res) => {
    const { category, venue, q, month, from, to, sort, limit, city } = req.query;
    let list = scoped(req);
    if (category && category !== 'all') {
      const cats = String(category).split(',');
      list = list.filter((e) => cats.includes(e.category));
    } else if (!q && !city) list = list.filter((e) => e.category !== 'oras'); // evenimentele din alte orașe apar doar la căutare
    if (venue) list = list.filter((e) => e.venue === venue);
    if (city) list = list.filter((e) => normalize(e.city || 'Costinești').startsWith(normalize(city)));
    if (month) list = list.filter((e) => e.start.slice(5, 7) === String(month).padStart(2, '0') || e.end.slice(5, 7) === String(month).padStart(2, '0'));
    if (from) list = list.filter((e) => e.end >= from);
    if (to) list = list.filter((e) => e.start <= to);
    if (q) {
      const needle = normalize(q);
      list = list.filter((e) => normalize([e.title, e.subtitle, e.genre, e.city, ctx.categories[e.category], ...(e.lineup || [])].filter(Boolean).join(' ')).includes(needle));
    }
    if (sort === 'price') list = [...list].sort((a, b) => (a.priceFrom ?? 0) - (b.priceFrom ?? 0));
    // serii / turnee: un singur card (prima dată), cu numărul de date
    const dates = new Map();
    if (req.query.group !== '0') {
      for (const e of list) if (e.series) dates.set(e.series, (dates.get(e.series) || 0) + 1);
      const seen = new Set();
      list = list.filter((e) => !e.series || (!seen.has(e.series) && seen.add(e.series)));
    }
    const total = list.length;
    if (limit) list = list.slice(0, Number(limit));
    res.json({ total, items: list.map((e) => (e.series && dates.get(e.series) > 1 ? { ...summary(e), seriesDates: dates.get(e.series) } : summary(e))) });
  });

  r.get('/events/:slug', (req, res) => {
    const ev = ctx.events.find((e) => e.slug === req.params.slug);
    if (!ev) return fail(res, 404, 'Evenimentul nu a fost găsit.');
    const tiers = ev.tiers.map((t) => {
      const inv = inventory(ev, t.id);
      const drop = ctx.drops.activeFor(ev.slug, t.id);
      const listings = store.filter('resale', (l) => l.status === 'active' && l.eventSlug === ev.slug && l.tierId === t.id);
      return {
        ...t,
        available: availableOf(inv),
        soldOut: availableOf(inv) === 0,
        drop: drop ? { id: drop.id, phase: drop.phase(), title: drop.title } : null,
        resale: listings.length ? { count: listings.length, minPrice: Math.min(...listings.map((l) => l.price)) } : null,
        waitlist: store.filter('waitlist', (w) => w.status === 'waiting' && w.eventSlug === ev.slug && w.tierId === t.id).length,
      };
    });
    const related = ctx.events
      .filter((e) => e.category === ev.category && e.slug !== ev.slug && e.start >= ev.start && (!ev.series || e.series !== ev.series))
      .slice(0, 4)
      .map(summary);
    const map = eventSeatmap(ev.slug);
    res.json({
      ...ev,
      tiers,
      seatmap: map ? { id: map.id, categories: map.categories } : null,
      priceFrom: map ? Math.min(...map.categories.map((c) => c.price)) : ev.priceFrom,
      categoryLabel: ctx.categories[ev.category],
      venueInfo: venues.find((v) => v.slug === ev.venue) || (ev.city ? { name: ev.subtitle } : null),
      plan: ev.installments ? installmentPlan(ev.priceFrom, ev.start) : null,
      access: publicAccess(ev.slug),
      experiences: ev.org ? [] : EXPERIENCES.filter((x) => !x.events || x.events.includes(ev.slug)).slice(0, 4).map((x) => ({ id: x.id, title: x.title, tagline: x.tagline, price: x.price, palette: x.palette })),
      related,
    });
  });

  r.get('/venues', (_req, res) => res.json(venues));
  r.get('/venues/:slug', (req, res) => {
    const v = venues.find((x) => x.slug === req.params.slug);
    if (!v) return fail(res, 404, 'Locația nu a fost găsită.');
    res.json({ ...v, events: ctx.events.filter((e) => e.venue === v.slug).map(summary) });
  });

  r.get('/articles', (req, res) => {
    const { category, limit } = req.query;
    let list = [...articles].sort((a, b) => b.date.localeCompare(a.date));
    if (category && category !== 'all') list = list.filter((a) => a.category === category);
    if (limit) list = list.slice(0, Number(limit));
    res.json(list.map(({ body, ...a }) => a));
  });
  r.get('/articles/:slug', (req, res) => {
    const a = articles.find((x) => x.slug === req.params.slug);
    if (!a) return fail(res, 404, 'Articolul nu a fost găsit.');
    res.json({ ...a, more: articles.filter((x) => x.slug !== a.slug).slice(0, 3).map(({ body, ...x }) => x) });
  });

  r.get('/faq', (req, res) => {
    const { category } = req.query;
    res.json(category ? faq.filter((f) => f.category === category) : faq);
  });

  r.get('/jobs', (_req, res) => res.json(jobs.map(({ responsibilities, requirements, ...j }) => j)));
  r.get('/jobs/:slug', (req, res) => {
    const j = jobs.find((x) => x.slug === req.params.slug);
    if (!j) return fail(res, 404, 'Rolul nu a fost găsit.');
    res.json(j);
  });

  // ------------------------------------------------------------------ extra-uri, pachete, experiențe
  r.get('/addons', (_req, res) => res.json(ADDONS));

  r.get('/packages/options', (req, res) => {
    const festivals = scoped(req).filter((e) => e.category === 'festival').map((e) => ({ slug: e.slug, title: e.title, start: e.start, end: e.end, palette: e.palette, tiers: e.tiers.filter((t) => !t.needsDate).map((t) => ({ id: t.id, name: t.name, price: t.price })) }));
    res.json({ festivals, origins: PACKAGE_ORIGINS, accommodations: ACCOMMODATIONS, transportLabels: TRANSPORT_LABELS });
  });
  r.post('/packages/quote', (req, res, next) => {
    try {
      res.json(packageQuote(req.body || {}, ctx.events));
    } catch (e) {
      next(e);
    }
  });

  r.get('/experiences', (req, res) => {
    const t = resolveTenant(req);
    const list = EXPERIENCES.filter((x) => !t || !x.events || x.events.some((s) => t.eventSlugs.includes(s)));
    res.json(
      list.map((x) => {
        const evs = x.events ? ctx.events.filter((e) => x.events.includes(e.slug)) : null;
        return { ...x, window: evs ? { start: evs[0].start, end: evs[evs.length - 1].end } : { start: SEASON.start, end: SEASON.end } };
      })
    );
  });
  r.get('/experiences/:id/availability', (req, res) => {
    const x = EXPERIENCES.find((e) => e.id === req.params.id);
    if (!x) return fail(res, 404, 'Experiență inexistentă.');
    const date = String(req.query.date || '');
    res.json({ date, slots: x.slots.map((s) => ({ slot: s, left: x.capacity - experienceBooked(x.id, date, s) })) });
  });

  // ------------------------------------------------------------------ formulare
  r.post('/contact', (req, res) => {
    const b = req.body || {};
    const fields = validate(b, {
      name: { required: true, min: 3, msg: 'Scrie-ți numele complet' },
      email: { required: true, email: true },
      phone: { required: true, min: 6, msg: 'Număr de telefon invalid' },
      details: { required: true, min: 10, msg: 'Descrie pe scurt cererea ta (minim 10 caractere)' },
      consent: { required: true, msg: 'Este necesar acordul pentru procesarea datelor' },
    });
    if (fields) return fail(res, 422, 'Verifică câmpurile marcate.', fields);
    const msg = store.insert('messages', { id: uid(), kind: 'client', name: str(b.name, 120), email: str(b.email, 160), phone: `${str(b.dial, 8)} ${str(b.phone, 30)}`.trim(), details: str(b.details, 4000), createdAt: new Date().toISOString() });
    res.status(201).json({ ok: true, id: msg.id });
  });

  r.post('/contact/business', (req, res) => {
    const b = req.body || {};
    const fields = validate(b, {
      company: { required: true, min: 2 },
      name: { required: true, min: 3 },
      email: { required: true, email: true },
      phone: { required: true, min: 6, msg: 'Număr de telefon invalid' },
      interest: { required: true, msg: 'Alege tipul colaborării' },
      message: { required: true, min: 10, msg: 'Minim 10 caractere' },
      consent: { required: true, msg: 'Este necesar acordul pentru procesarea datelor' },
    });
    if (fields) return fail(res, 422, 'Verifică câmpurile marcate.', fields);
    store.insert('messages', { id: uid(), kind: 'business', company: str(b.company, 160), name: str(b.name, 120), email: str(b.email, 160), phone: `${str(b.dial, 8)} ${str(b.phone, 30)}`.trim(), interest: str(b.interest, 60), message: str(b.message, 4000), createdAt: new Date().toISOString() });
    res.status(201).json({ ok: true });
  });

  r.post('/reservations', (req, res) => {
    const b = req.body || {};
    const fields = validate(b, { eventSlug: { required: true }, name: { required: true, min: 3 }, phone: { required: true, min: 6, msg: 'Număr de telefon invalid' }, persons: { required: true } });
    if (fields) return fail(res, 422, 'Verifică câmpurile marcate.', fields);
    const ev = ctx.events.find((e) => e.slug === b.eventSlug);
    if (!ev) return fail(res, 404, 'Evenimentul nu a fost găsit.');
    const persons = Number(b.persons);
    if (!Number.isInteger(persons) || persons < 1 || persons > 20) return fail(res, 422, 'Număr de persoane invalid.', { persons: '1–20 persoane' });
    const code = `MASA-${uid().slice(0, 6).toUpperCase()}`;
    store.insert('reservations', { id: uid(), code, eventSlug: ev.slug, eventTitle: ev.title, date: ev.start, name: str(b.name, 120), phone: str(b.phone, 30), persons, notes: str(b.notes, 500), createdAt: new Date().toISOString() });
    res.status(201).json({ ok: true, code });
  });

  r.post('/jobs/:slug/apply', (req, res) => {
    const job = jobs.find((x) => x.slug === req.params.slug);
    if (!job) return fail(res, 404, 'Rolul nu a fost găsit.');
    const b = req.body || {};
    const fields = validate(b, {
      name: { required: true, min: 3 },
      email: { required: true, email: true },
      phone: { required: true, min: 6, msg: 'Număr de telefon invalid' },
      link: { required: true, min: 6, msg: 'Adaugă un link către CV / LinkedIn / portofoliu' },
      consent: { required: true, msg: 'Este necesar acordul pentru procesarea datelor' },
    });
    if (fields) return fail(res, 422, 'Verifică câmpurile marcate.', fields);
    store.insert('applications', { id: uid(), job: job.slug, name: str(b.name, 120), email: str(b.email, 160), phone: str(b.phone, 30), link: str(b.link, 500), message: str(b.message, 4000), createdAt: new Date().toISOString() });
    res.status(201).json({ ok: true });
  });

  return r;
}
