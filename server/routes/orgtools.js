// Uneltele organizatorului din portal: statistici, coduri promo, participanți (+ CSV, retrimitere bilet),
// mesaje către deținătorii de bilete, check-in la porți cu contul organizatorului (doar biletele lui).
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { requireOrg } from '../lib/organizers.js';
import { computeAnalytics } from '../lib/analytics.js';
import { normCode } from '../lib/promo.js';
import { publicToken } from '../lib/tickets.js';
import { scanAny, accConfig, DEFAULT_ZONES } from '../lib/accreditations.js';
import { queueMessage } from '../lib/marketing.js';
import { notify } from '../lib/orders.js';

const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const STAFF = ['scanner', 'cashier', 'manager', 'owner'];
const GONE = new Set(['resold', 'upgraded', 'exchanged']);

export default function orgtools(ctx) {
  const r = Router();
  const ownEvent = (req, res) => {
    if (!req.tenant.eventSlugs.includes(req.params.ev)) {
      fail(res, 404, 'Evenimentul nu aparține organizatorului.');
      return null;
    }
    const ev = ctx.events.find((e) => e.slug === req.params.ev) || { slug: req.params.ev, title: req.params.ev };
    return ev;
  };

  // ------------------------------------------------------------------ statistici
  r.get('/org/:slug/analytics', requireOrg('manager'), (req, res) => {
    res.json(computeAnalytics(ctx, { range: req.query.range, event: str(req.query.event, 120) || null, slugs: req.tenant.eventSlugs, promoTenant: req.tenant.slug }));
  });

  // ------------------------------------------------------------------ coduri promo
  r.get('/org/:slug/promo', requireOrg('manager'), (req, res) => {
    res.json({
      codes: store.filter('promoCodes', (p) => p.tenant === req.tenant.slug && p.source !== 'voucher').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
      vouchers: store.filter('promoCodes', (p) => p.tenant === req.tenant.slug && p.source === 'voucher').length,
      events: req.tenant.eventSlugs.map((s) => ctx.events.find((e) => e.slug === s)).filter(Boolean).map((e) => ({ slug: e.slug, title: e.title })),
    });
  });
  r.post('/org/:slug/promo', requireOrg('manager'), (req, res) => {
    const b = req.body || {};
    const code = normCode(b.code);
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return fail(res, 422, 'Codul are 3–30 caractere: litere, cifre, - și _.', { code: 'Cod invalid' });
    if (store.find('promoCodes', (p) => p.code === code)) return fail(res, 409, 'Codul există deja (codurile sunt unice în toată platforma).', { code: 'Există deja' });
    const value = Number(b.value);
    if (!(value > 0) || (b.type === 'percent' && value > 100)) return fail(res, 422, 'Valoare invalidă.', { value: 'Invalid' });
    const p = store.insert('promoCodes', {
      id: uid(), code, type: b.type === 'fixed' ? 'fixed' : 'percent', value, tenant: req.tenant.slug,
      eventSlugs: (Array.isArray(b.eventSlugs) ? b.eventSlugs : []).filter((s) => req.tenant.eventSlugs.includes(s)),
      minOrder: Number(b.minOrder) || 0, maxUses: Number(b.maxUses) || 0, perCustomer: Number(b.perCustomer) || 0,
      validFrom: str(b.validFrom, 10) || null, validTo: str(b.validTo, 10) || null, active: true, uses: 0, revenue: 0, source: 'organizer', createdAt: new Date().toISOString(),
    });
    res.status(201).json(p);
  });
  r.patch('/org/:slug/promo/:id', requireOrg('manager'), (req, res) => {
    const p = store.find('promoCodes', (x) => x.id === req.params.id && x.tenant === req.tenant.slug);
    if (!p) return fail(res, 404, 'Cod inexistent.');
    if ('active' in (req.body || {})) p.active = Boolean(req.body.active);
    store.touch();
    res.json(p);
  });

  // ------------------------------------------------------------------ participanți
  const attendees = (ev) => {
    const orders = new Map(store.filter('orders', (o) => o.status === 'paid').map((o) => [o.id, o]));
    return store
      .filter('tickets', (t) => t.eventSlug === ev.slug && !GONE.has(t.status))
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      .map((t) => {
        const o = orders.get(t.upgradeOrderId) || orders.get(t.orderId);
        return { id: t.id, code: t.code, name: t.ownerName, email: t.ownerEmail.endsWith('.nibiru.local') ? '' : t.ownerEmail, phone: o?.customer?.phone || '', tier: t.tierName, status: t.status, price: t.faceValue, orderNumber: orders.get(t.orderId)?.number || '', source: orders.get(t.orderId)?.source || '', boughtAt: t.createdAt, checkedInAt: t.scans?.[0]?.at || null, scans: t.scans?.length || 0 };
      });
  };
  r.get('/org/:slug/events/:ev/attendees', requireOrg('manager'), (req, res) => {
    const ev = ownEvent(req, res);
    if (!ev) return;
    const q = String(req.query.q || '').toLowerCase().trim();
    const all = attendees(ev);
    const list = q ? all.filter((a) => `${a.name} ${a.email} ${a.code} ${a.orderNumber} ${a.phone}`.toLowerCase().includes(q)) : all;
    res.json({
      total: all.length,
      valid: all.filter((a) => a.status === 'valid').length,
      checkedIn: all.filter((a) => a.checkedInAt).length,
      refunded: all.filter((a) => a.status === 'refunded').length,
      rows: list.slice(0, 500),
      truncated: list.length > 500,
    });
  });
  r.get('/org/:slug/events/:ev/attendees.csv', requireOrg('manager'), (req, res) => {
    const ev = ownEvent(req, res);
    if (!ev) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['Cod bilet', 'Nume', 'Email', 'Telefon', 'Categorie', 'Stare', 'Preț (RON)', 'Comanda', 'Canal', 'Cumpărat', 'Check-in'];
    const rows = attendees(ev).map((a) => [a.code, a.name, a.email, a.phone, a.tier, a.status, a.price, a.orderNumber, a.source, a.boughtAt?.slice(0, 16).replace('T', ' '), a.checkedInAt ? a.checkedInAt.slice(0, 16).replace('T', ' ') : ''].map(esc).join(','));
    res.type('text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="participanti-${ev.slug}.csv"`).send(`﻿${[head.map(esc).join(','), ...rows].join('\r\n')}`);
  });
  r.post('/org/:slug/tickets/:id/resend', requireOrg('manager'), async (req, res) => {
    const t = store.find('tickets', (x) => x.id === req.params.id);
    if (!t || !req.tenant.eventSlugs.includes(t.eventSlug)) return fail(res, 404, 'Biletul nu există.');
    if (t.status !== 'valid') return fail(res, 409, 'Biletul nu mai este valabil.');
    const to = str(req.body?.email, 120).toLowerCase() || t.ownerEmail;
    if (!to || to.endsWith('.nibiru.local')) return fail(res, 422, 'Biletul a fost cumpărat la casă fără email: introdu o adresă.', { email: 'Obligatoriu' });
    const link = `${APP_URL}/bilet/${publicToken(t)}`;
    await queueMessage({ campaignId: `org-resend:${req.tenant.slug}`, channel: 'email', to, name: t.ownerName, subject: `Biletul tău — ${t.title}`, body: `Salut!\n\nBiletul tău (${t.tierName}, cod ${t.code}) cu QR dinamic: ${link}\n\nÎl găsești și în cont, la Biletele mele.`, link, transactional: true });
    res.json({ ok: true, to });
  });

  // ------------------------------------------------------------------ mesaje către participanți
  r.get('/org/:slug/events/:ev/messages', requireOrg('manager'), (req, res) => {
    const ev = ownEvent(req, res);
    if (!ev) return;
    res.json(store.filter('orgMessages', (m) => m.tenant === req.tenant.slug && m.eventSlug === ev.slug).reverse());
  });
  r.post('/org/:slug/events/:ev/messages', requireOrg('manager'), async (req, res) => {
    const ev = ownEvent(req, res);
    if (!ev) return;
    const subject = str(req.body?.subject, 150);
    const body = str(req.body?.body, 3000);
    const sms = Boolean(req.body?.sms);
    if (!subject || body.length < 10) return fail(res, 422, 'Scrie un subiect și un mesaj (minim 10 caractere).', { subject: !subject ? 'Obligatoriu' : undefined, body: body.length < 10 ? 'Prea scurt' : undefined });
    const people = new Map();
    for (const a of attendees(ev).filter((x) => x.status === 'valid')) {
      const key = a.email || a.phone;
      if (key && !people.has(key)) people.set(key, a);
    }
    let emails = 0;
    let smsCount = 0;
    for (const a of people.values()) {
      if (a.email) {
        await queueMessage({ campaignId: `org-msg:${req.tenant.slug}`, channel: 'email', to: a.email, name: a.name, subject: `${ev.title}: ${subject}`, body: `${body}\n\n— ${req.tenant.name}`, link: `${APP_URL}/event/${ev.slug}`, transactional: true });
        notify({ email: a.email }, `${ev.title}: ${subject}`, body.slice(0, 200), `/event/${ev.slug}`);
        emails++;
      }
      if (sms && a.phone) {
        await queueMessage({ campaignId: `org-msg:${req.tenant.slug}`, channel: 'sms', to: a.phone, name: a.name, body: `${req.tenant.name}: ${subject}. ${body}`.slice(0, 300), link: null, transactional: true });
        smsCount++;
      }
    }
    const m = store.insert('orgMessages', { id: uid(), tenant: req.tenant.slug, eventSlug: ev.slug, subject, body, sms, recipients: people.size, emails, smsCount, by: req.user?.email || 'admin', at: new Date().toISOString() });
    res.status(201).json(m);
  });

  // ------------------------------------------------------------------ check-in (porți) cu contul organizatorului
  r.get('/org/:slug/scan/info', requireOrg(STAFF), (req, res) => {
    const events = req.tenant.eventSlugs.map((s) => ctx.events.find((e) => e.slug === s)).filter((e) => e && !e.cancelled).sort((a, b) => a.start.localeCompare(b.start));
    const ev = events.find((e) => e.slug === req.query.event) || events[0] || null;
    if (!ev) return res.json({ tenant: { slug: req.tenant.slug, name: req.tenant.name }, events: [], event: null });
    const tickets = store.filter('tickets', (t) => t.eventSlug === ev.slug && ['valid', 'listed'].includes(t.status));
    const scans = store.filter('accScans', (s) => s.eventSlug === ev.slug);
    res.json({
      tenant: { slug: req.tenant.slug, name: req.tenant.name },
      events: events.map((e) => ({ slug: e.slug, title: e.title, start: e.start })),
      event: { slug: ev.slug, title: ev.title, start: ev.start },
      zones: accConfig(ev.slug).zones || DEFAULT_ZONES,
      stats: { tickets: tickets.length, checkedIn: tickets.filter((t) => t.scans?.length).length, denied: scans.filter((s) => !s.ok && s.at.slice(0, 10) === new Date().toISOString().slice(0, 10)).length },
      recent: scans.slice(-8).reverse().map((s) => ({ at: s.at, name: s.name, ok: s.ok, reason: s.reason || null, zone: s.zone })),
    });
  });
  r.post('/org/:slug/scan', requireOrg(STAFF), (req, res) => {
    const payload = String(req.body?.payload || '').trim();
    const deny = (reason, message, extra = {}) => res.status(409).json({ ok: false, reason, message, error: message, ...extra });
    const m = /^NB[1P]:([0-9a-f-]{36}):/.exec(payload);
    if (!m) return deny('format', 'Cod QR invalid.');
    const t = store.find('tickets', (x) => x.id === m[1]);
    const a = !t && store.find('accreditations', (x) => x.id === m[1]);
    const slug = t?.eventSlug || a?.eventSlug;
    if (!slug || !req.tenant.eventSlugs.includes(slug)) return deny('foreign', `Codul nu este pentru evenimentele ${req.tenant.name}.`);
    if (req.body?.eventSlug && slug !== req.body.eventSlug) {
      const other = ctx.events.find((e) => e.slug === slug);
      return deny('event', `Bilet pentru alt eveniment: ${other?.title || slug}.`, { ticket: t ? { title: t.title, tierName: t.tierName, ownerName: t.ownerName } : undefined });
    }
    const result = scanAny(payload, { gate: str(req.body?.gate, 60) || 'Intrare', zone: str(req.body?.zone, 40) || 'general' });
    res.status(result.ok ? 200 : 409).json(result.ok ? result : { ...result, error: result.message });
  });

  return r;
}
