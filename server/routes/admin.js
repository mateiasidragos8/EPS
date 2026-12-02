import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { store } from '../lib/store.js';
import { fail, str, uid, EMAIL_RE } from '../lib/http.js';
import { requireAdmin, ensureUserFields, DEMO_MODE } from '../lib/auth.js';
import { createPaidOrder } from '../lib/orders.js';
import { inventory } from '../lib/pricing.js';
import { BASE_DOMAIN, CNAME_TARGET, tenantView, validSlug, validateCustomDomain, setCustomDomain, verifyDomain } from '../lib/tenants.js';

export default function admin(ctx) {
  const r = Router();

  // ------------------------------------------------------------------ date demo
  // Un vânzător demo cu 3 bilete Rock Days VIP (categorie sold-out), 2 listate la revânzare.
  const SELLER = 'vanzator.demo@nibiru.test';
  if (process.env.SEED_DEMO !== '0' && !store.find('users', (u) => u.email === SELLER)) {
    // ID fix (ca la celelalte conturi demo), ca logarea să fie valabilă pe orice instanță
    const seller = ensureUserFields(store.insert('users', { id: 'demo-vanzator-demo', email: SELLER, firstName: 'Vânzător', lastName: 'Demo', phone: '', passwordHash: bcrypt.hashSync('demo-parola-123', 8), createdAt: new Date().toISOString(), demo: true }));
    const ev = ctx.events.find((e) => e.slug === 'rock-days-2027');
    const tier = ev.tiers.find((t) => t.id === 'vip');
    const inv = inventory(ev, 'vip');
    inv.sold = Math.max(0, inv.sold - 3); // biletele vânzătorului fac parte din cele 40 vândute
    const order = createPaidOrder({
      source: 'seed',
      user: seller,
      customer: { email: SELLER, firstName: 'Vânzător', lastName: 'Demo', phone: '', country: 'România', city: 'București', county: 'București' },
      lines: [{ type: 'event', slug: ev.slug, title: ev.title, tierId: 'vip', tierName: tier.name, date: null, start: ev.start, end: ev.end, time: ev.time, qty: 3, unitPrice: tier.price, total: tier.price * 3 }],
      holds: [{ invId: inv.id, qty: 3 }],
    });
    order.ticketIds.slice(0, 2).forEach((id, i) => {
      const t = store.find('tickets', (x) => x.id === id);
      t.status = 'listed';
      const price = i === 0 ? tier.price : Math.floor(tier.price * 1.05);
      store.insert('resale', { id: uid(), ticketId: t.id, sellerId: seller.id, sellerEmail: SELLER, sellerName: 'Vânzător D.', eventSlug: ev.slug, tierId: 'vip', title: ev.title, tierName: tier.name, dates: null, price, faceValue: tier.price, cap: Math.floor(tier.price * 1.1 * 100) / 100, status: 'active', listedAt: new Date().toISOString() });
    });
  }

  r.get('/admin/overview', requireAdmin, (_req, res) => {
    const paid = store.filter('orders', (o) => o.status === 'paid');
    const bySource = {};
    for (const o of paid) {
      bySource[o.source || 'web'] ||= { orders: 0, revenue: 0 };
      bySource[o.source || 'web'].orders++;
      bySource[o.source || 'web'].revenue += o.total;
    }
    res.json({
      orders: paid.length,
      revenue: Math.round(paid.reduce((s, o) => s + o.total, 0)),
      tickets: store.filter('tickets', (t) => t.status !== 'resold').length,
      scanned: store.filter('tickets', (t) => t.scans.length).length,
      users: store.all('users').length,
      resaleActive: store.filter('resale', (l) => l.status === 'active').length,
      resaleSold: store.filter('resale', (l) => l.status === 'sold').length,
      waitlist: store.filter('waitlist', (w) => w.status === 'waiting').length,
      walletBalance: Math.round(store.all('wallets').reduce((s, w) => s + w.balance, 0)),
      walletRefunded: Math.round(store.all('wallets').reduce((s, w) => s + (w.refunded || 0), 0)),
      ambassadorCommission: Math.round(store.all('referrals').reduce((s, x) => s + x.commission, 0)),
      pastAttendees: store.all('pastAttendees').length,
      bySource,
      inventory: store.all('inventory').filter((i) => i.sold || i.held).map((i) => ({ ...i, available: Math.max(0, i.capacity - i.sold - i.held) })),
    });
  });

  // Import participanți la ediția anterioară (pentru early access). Un email pe linie.
  r.post('/admin/past-attendees', requireAdmin, (req, res) => {
    const emails = String(req.body?.emails || '')
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => EMAIL_RE.test(e));
    let added = 0;
    for (const email of new Set(emails)) {
      if (!store.find('pastAttendees', (p) => p.email === email)) {
        store.insert('pastAttendees', { email, edition: str(req.body?.edition, 20) || '2026', at: new Date().toISOString() });
        added++;
      }
    }
    res.json({ added, total: store.all('pastAttendees').length });
  });

  // ------------------------------------------------------------------ white label: subdomeniul nostru sau domeniul lor
  const findTenant = (req, res) => {
    const t = store.find('tenants', (x) => x.slug === req.params.slug);
    if (!t) fail(res, 404, 'Magazinul nu a fost găsit.');
    return t;
  };

  r.get('/admin/tenants', requireAdmin, (_req, res) => res.json({ baseDomain: BASE_DOMAIN, cnameTarget: CNAME_TARGET, demo: DEMO_MODE, tenants: store.all('tenants').map(tenantView) }));

  r.post('/admin/tenants', requireAdmin, (req, res) => {
    const b = req.body || {};
    const slug = str(b.slug, 30).toLowerCase();
    if (!validSlug(slug)) return fail(res, 422, 'Subdomeniul poate conține doar litere mici, cifre și cratimă (2–30 caractere) și nu poate fi un nume rezervat.', { slug: 'Subdomeniu invalid' });
    if (store.find('tenants', (t) => t.slug === slug)) return fail(res, 409, 'Subdomeniul este deja folosit.', { slug: 'Ocupat' });
    const eventSlugs = (Array.isArray(b.eventSlugs) ? b.eventSlugs : []).filter((s) => ctx.events.some((e) => e.slug === s));
    if (!eventSlugs.length) return fail(res, 422, 'Alege cel puțin un eveniment.', { eventSlugs: 'Alege evenimentele' });
    if (b.customDomain) {
      const err = validateCustomDomain(b.customDomain);
      if (err) return fail(res, 422, err, { customDomain: err });
    }
    const palette = (Array.isArray(b.palette) ? b.palette : []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 3);
    const t = store.insert('tenants', { slug, name: str(b.name, 60) || slug, tagline: str(b.tagline, 120), eventSlugs, palette: palette.length === 3 ? palette : ['#ff6a3d', '#ff2e88', '#7c5cff'], customDomain: null, domainStatus: null, verifyToken: null, createdAt: new Date().toISOString() });
    if (b.customDomain) setCustomDomain(t, b.customDomain);
    res.status(201).json(tenantView(t));
  });

  // Schimbă domeniul: { customDomain: "bilete.festival.ro" } sau { customDomain: null } pentru a rămâne doar pe subdomeniul nostru.
  r.put('/admin/tenants/:slug/domain', requireAdmin, (req, res) => {
    const t = findTenant(req, res);
    if (!t) return;
    const domain = req.body?.customDomain ? String(req.body.customDomain) : null;
    if (domain && domain !== t.customDomain) {
      const err = validateCustomDomain(domain);
      if (err) return fail(res, 422, err, { customDomain: err });
    }
    if (domain !== t.customDomain) setCustomDomain(t, domain);
    res.json(tenantView(t));
  });

  r.post('/admin/tenants/:slug/verify', requireAdmin, async (req, res, next) => {
    try {
      const t = findTenant(req, res);
      if (!t) return;
      if (!t.customDomain) return fail(res, 400, 'Magazinul folosește doar subdomeniul NIBIRU.');
      const checks = await verifyDomain(t);
      res.json({ ...tenantView(t), checks });
    } catch (e) {
      next(e);
    }
  });

  // Doar în mediul demo: domeniile de test nu au DNS real, așa că verificarea se poate simula.
  r.post('/admin/tenants/:slug/verify-demo', requireAdmin, (req, res) => {
    if (!DEMO_MODE) return fail(res, 403, 'Disponibil doar în mediul demo.');
    const t = findTenant(req, res);
    if (!t?.customDomain) return t ? fail(res, 400, 'Nu există domeniu propriu de verificat.') : undefined;
    Object.assign(t, { domainStatus: 'verified', verifiedAt: new Date().toISOString(), lastCheck: { at: new Date().toISOString(), simulated: true } });
    store.touch();
    res.json(tenantView(t));
  });

  return r;
}
