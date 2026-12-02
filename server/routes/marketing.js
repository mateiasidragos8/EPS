import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { resolveTenant } from '../lib/tenants.js';
import { normCode } from '../lib/promo.js';
import {
  RULES, audience, evaluateSegment, render, queueMessage, trackedLink, automationConfig, saveAutomation, abandonedCartTick,
  orderFromRecoveryToken, emailFromUnsubscribeToken, pixelsConfig, savePixels,
} from '../lib/marketing.js';

const round2 = (n) => Math.round(n * 100) / 100;

export default function marketing(ctx) {
  const r = Router();

  setInterval(() => abandonedCartTick().catch((e) => console.error('abandoned-cart:', e.message)), 60_000).unref();

  // ------------------------------------------------------------------ coduri promoționale
  r.get('/admin/promo', requireAdmin, (_req, res) => {
    res.json(store.all('promoCodes').filter((p) => p.source !== 'abandoned-cart' || p.uses).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
  });
  r.post('/admin/promo', requireAdmin, (req, res) => {
    const b = req.body || {};
    const code = normCode(b.code);
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return fail(res, 422, 'Codul are 3–30 caractere: litere, cifre, - și _.', { code: 'Cod invalid' });
    if (store.find('promoCodes', (p) => p.code === code)) return fail(res, 409, 'Codul există deja.', { code: 'Există deja' });
    const value = Number(b.value);
    if (!(value > 0) || (b.type === 'percent' && value > 100)) return fail(res, 422, 'Valoare invalidă.', { value: 'Invalid' });
    const p = store.insert('promoCodes', {
      id: uid(), code, type: b.type === 'fixed' ? 'fixed' : 'percent', value,
      eventSlugs: (Array.isArray(b.eventSlugs) ? b.eventSlugs : []).filter((s) => ctx.events.some((e) => e.slug === s)),
      minOrder: Number(b.minOrder) || 0, maxUses: Number(b.maxUses) || 0, perCustomer: Number(b.perCustomer) || 0,
      validFrom: str(b.validFrom, 10) || null, validTo: str(b.validTo, 10) || null, active: true, uses: 0, revenue: 0, source: 'manual', createdAt: new Date().toISOString(),
    });
    res.status(201).json(p);
  });
  r.patch('/admin/promo/:id', requireAdmin, (req, res) => {
    const p = store.find('promoCodes', (x) => x.id === req.params.id);
    if (!p) return fail(res, 404, 'Cod inexistent.');
    if ('active' in (req.body || {})) p.active = Boolean(req.body.active);
    store.touch();
    res.json(p);
  });

  // ------------------------------------------------------------------ audiență și segmente
  r.get('/admin/marketing/meta', requireAdmin, (_req, res) => {
    res.json({ rules: RULES, events: ctx.events.filter((e) => e.category !== 'center-stage').map((e) => ({ slug: e.slug, title: e.title })), categories: [['event', 'Bilete eveniment'], ['promenada', 'Promenadă'], ['package', 'Pachete Journey'], ['experience', 'Experiențe'], ['addon', 'Extra'], ['seats', 'Locuri numerotate']] });
  });

  r.get('/admin/audience', requireAdmin, (_req, res) => {
    const list = audience();
    res.json({
      total: list.length,
      consented: list.filter((p) => p.consent && !p.unsubscribed).length,
      unsubscribed: list.filter((p) => p.unsubscribed).length,
      abandoned: list.filter((p) => p.abandoned).length,
      top: list.sort((a, b) => b.spent - a.spent).slice(0, 15).map((p) => ({ email: p.email, name: p.name, city: p.city, orders: p.orders, spent: p.spent, consent: p.consent && !p.unsubscribed })),
    });
  });

  r.post('/admin/segments/preview', requireAdmin, (req, res) => {
    const { all, reachable } = evaluateSegment(req.body?.rules || []);
    res.json({ matching: all.length, reachable: reachable.length, sample: reachable.slice(0, 5).map((p) => ({ name: p.name, email: p.email.replace(/^(.{2}).*(@.*)$/, '$1•••$2'), city: p.city, spent: p.spent })) });
  });

  r.get('/admin/segments', requireAdmin, (_req, res) => res.json(store.filter('segments', (s) => !s.tenant).map((s) => ({ ...s, size: evaluateSegment(s.rules).reachable.length }))));
  r.post('/admin/segments', requireAdmin, (req, res) => {
    const name = str(req.body?.name, 60);
    const rules = (Array.isArray(req.body?.rules) ? req.body.rules : []).filter((x) => RULES[x?.type]).map((x) => ({ type: x.type, value: x.value ?? null }));
    if (!name) return fail(res, 422, 'Dă un nume segmentului.', { name: 'Obligatoriu' });
    res.status(201).json(store.insert('segments', { id: uid(), name, rules, createdAt: new Date().toISOString() }));
  });

  // ------------------------------------------------------------------ campanii
  const campaignStats = (c) => {
    const msgs = store.filter('mktMessages', (m) => m.campaignId === c.id);
    const orders = store.filter('orders', (o) => o.status === 'paid' && o.attribution?.campaign === c.id);
    return { recipients: msgs.length, sent: msgs.filter((m) => ['simulated', 'sent'].includes(m.status)).length, conversions: orders.length, revenue: round2(orders.reduce((s, o) => s + o.total, 0)) };
  };

  r.get('/admin/campaigns', requireAdmin, (_req, res) => {
    const auto = { id: 'abandoned-cart', name: 'Automat: coș abandonat', channel: automationConfig().channel, status: automationConfig().enabled ? 'activă' : 'oprită', automated: true };
    res.json([auto, ...store.filter('mktCampaigns', (c) => !c.tenant).sort((a, b) => b.createdAt.localeCompare(a.createdAt))].map((c) => ({ ...c, stats: campaignStats(c) })));
  });

  r.post('/admin/campaigns', requireAdmin, async (req, res) => {
    const b = req.body || {};
    const channel = ['email', 'sms', 'whatsapp'].includes(b.channel) ? b.channel : 'email';
    const name = str(b.name, 80);
    const body = str(b.body, channel === 'sms' ? 300 : 3000);
    if (!name || !body) return fail(res, 422, 'Completează numele și mesajul.');
    if (channel === 'email' && !str(b.subject, 150)) return fail(res, 422, 'Emailul are nevoie de subiect.', { subject: 'Obligatoriu' });
    const segment = b.segmentId ? store.find('segments', (s) => s.id === b.segmentId) : null;
    const rules = segment ? segment.rules : Array.isArray(b.rules) ? b.rules : [];
    const promo = b.promoCode ? store.find('promoCodes', (p) => p.code === normCode(b.promoCode) && p.active) : null;
    if (b.promoCode && !promo) return fail(res, 422, 'Codul promoțional nu există sau nu e activ.', { promoCode: 'Cod invalid' });
    const c = store.insert('mktCampaigns', { id: uid(), name, channel, subject: str(b.subject, 150) || null, body, linkPath: str(b.linkPath, 200) || '/events', segmentId: segment?.id || null, segmentName: segment?.name || 'Toți cei cu acord', rules, promoCode: promo?.code || null, status: 'trimisă', createdAt: new Date().toISOString() });
    const { reachable } = evaluateSegment(rules);
    const link = trackedLink(c.linkPath, c.id, channel);
    for (const p of reachable) {
      await queueMessage({ campaignId: c.id, channel, to: p.email, name: p.name, subject: c.subject ? render(c.subject, p, { code: c.promoCode }) : null, body: render(body, p, { code: c.promoCode, link }), link });
    }
    c.sentAt = new Date().toISOString();
    store.touch();
    res.status(201).json({ ...c, stats: campaignStats(c) });
  });

  r.get('/admin/campaigns/:id/messages', requireAdmin, (req, res) => {
    res.json(store.filter('mktMessages', (m) => m.campaignId === req.params.id).slice(-50).reverse().map(({ body, ...m }) => ({ ...m, preview: body.slice(0, 220) })));
  });

  // ------------------------------------------------------------------ automatizare + pixeli
  r.get('/admin/automation', requireAdmin, (_req, res) => res.json(automationConfig()));
  r.put('/admin/automation', requireAdmin, (req, res) => {
    const b = req.body || {};
    res.json(saveAutomation({ enabled: Boolean(b.enabled), delayMinutes: Math.max(5, Math.min(1440, Number(b.delayMinutes) || 30)), channel: ['email', 'sms', 'whatsapp'].includes(b.channel) ? b.channel : 'email', discountPercent: Math.max(0, Math.min(50, Number(b.discountPercent) || 0)), subject: str(b.subject, 150), body: str(b.body, 2000) }));
  });
  // Rulare manuală (demo): nu mai așteaptă întârzierea configurată
  r.post('/admin/automation/run', requireAdmin, async (_req, res) => res.json({ sent: await abandonedCartTick(Date.now(), { ignoreDelay: true }) }));

  r.get('/admin/pixels', requireAdmin, (_req, res) => {
    const { metaCapiToken, ...rest } = pixelsConfig();
    res.json({ ...rest, hasCapiToken: Boolean(metaCapiToken) });
  });
  r.put('/admin/pixels', requireAdmin, (req, res) => {
    const b = req.body || {};
    const clean = (v, re) => (v && re.test(String(v).trim()) ? String(v).trim() : '');
    savePixels({ metaPixelId: clean(b.metaPixelId, /^\d{6,20}$/), tiktokPixelId: clean(b.tiktokPixelId, /^[A-Z0-9]{10,30}$/i), ga4Id: clean(b.ga4Id, /^G-[A-Z0-9]{4,20}$/i), metaCapiToken: str(b.metaCapiToken, 400) || undefined, metaApiVersion: clean(b.metaApiVersion, /^v\d{2}\.\d$/) || 'v21.0' });
    const { metaCapiToken, ...rest } = pixelsConfig();
    res.json({ ...rest, hasCapiToken: Boolean(metaCapiToken) });
  });

  // ------------------------------------------------------------------ public
  r.get('/marketing/pixels', (req, res) => {
    const t = resolveTenant(req);
    const own = t ? pixelsConfig(t.slug) : null;
    const { metaPixelId, tiktokPixelId, ga4Id } = own && (own.metaPixelId || own.tiktokPixelId || own.ga4Id) ? own : pixelsConfig();
    res.json({ metaPixelId, tiktokPixelId, ga4Id });
  });

  r.post('/unsubscribe/:token', (req, res) => {
    const email = emailFromUnsubscribeToken(req.params.token);
    if (!email) return fail(res, 400, 'Link de dezabonare invalid.');
    if (!store.find('unsubscribes', (u) => u.email === email)) store.insert('unsubscribes', { email, at: new Date().toISOString() });
    const u = store.find('users', (x) => x.email === email);
    if (u) u.newsletter = false;
    store.touch();
    res.json({ ok: true, email: email.replace(/^(.{2}).*(@.*)$/, '$1•••$2') });
  });

  // Restaurează coșul dintr-un link de recuperare (coș abandonat)
  r.get('/cart/recover/:token', (req, res) => {
    const o = orderFromRecoveryToken(req.params.token);
    if (!o) return fail(res, 404, 'Linkul de recuperare nu mai este valabil.');
    const items = [];
    for (const l of o.lines) {
      if (l.type === 'event') items.push({ type: 'event', slug: l.slug, tierId: l.tierId, qty: l.qty, date: l.date || undefined, title: l.title, tierName: l.tierName, unitPrice: l.unitPrice, start: l.start, end: l.end });
      else if (l.type === 'promenada') items.push({ type: 'promenada', ticket: l.ticket, persons: l.persons, dates: l.dates, days: l.days, title: l.title, tierName: l.tierName, unitPrice: l.unitPrice, slug: `promenada-${l.ticket}` });
      else if (l.type === 'addon') items.push({ type: 'addon', addonId: l.addonId, qty: l.qty, date: l.date || undefined, size: l.size || undefined, amount: l.amount, title: l.title, tierName: l.tierName, unitPrice: l.unitPrice });
      else if (l.type === 'experience') items.push({ type: 'experience', experienceId: l.experienceId, date: l.date, slot: l.slot, qty: l.qty, title: l.title, tierName: l.tierName, unitPrice: l.unitPrice });
      else if (l.type === 'package') items.push({ type: 'package', festivalSlug: l.quote.festivalSlug, tierId: l.quote.tier.id, origin: l.quote.capacityKey.split(':')[1], transport: l.quote.transport.id, accommodation: l.quote.accommodation.id, nights: l.quote.nights, persons: l.quote.persons, title: l.title, tierName: l.tierName, total: l.total, unitPrice: l.unitPrice, start: l.start });
      // locurile numerotate nu se restaurează automat: pot fi luate între timp
    }
    res.json({ items, promoCode: o.recovery?.code || null, customer: { email: o.customer.email, firstName: o.customer.firstName, lastName: o.customer.lastName } });
  });

  return r;
}
