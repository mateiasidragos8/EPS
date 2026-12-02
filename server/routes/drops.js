import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, EMAIL_RE } from '../lib/http.js';
import { readUser, requireUser, requireAdmin, isPastAttendee } from '../lib/auth.js';
import { requireOrg } from '../lib/organizers.js';
import { createPaidOrder } from '../lib/orders.js';
import { inventory } from '../lib/pricing.js';

export default function drops(ctx) {
  const r = Router();
  const dm = ctx.drops;

  const findEventTier = (slug, tierId) => {
    const ev = ctx.events.find((e) => e.slug === slug);
    const tier = ev?.tiers.find((t) => t.id === tierId);
    return ev && tier ? { ev, tier } : null;
  };

  function createDrop(cfg) {
    const et = findEventTier(cfg.eventSlug, cfg.tierId);
    if (!et) throw Object.assign(new Error('Eveniment sau categorie inexistentă.'), { status: 400 });
    return dm.create({
      ...cfg,
      eventTitle: et.ev.title,
      tierName: et.tier.name,
      price: cfg.price ?? et.tier.price,
      palette: et.ev.palette,
      title: cfg.title || `${et.ev.title} — ${et.tier.name}`,
    });
  }

  // Drop-uri demo, ca să poată fi încercate imediat din interfață (starea se resetează la repornire).
  if (process.env.SEED_DROPS !== '0') {
    const now = Date.now();
    createDrop({ id: 'demo-kpop-general', title: 'K-Pop Days 2027 — General Sale', eventSlug: 'kpop-days-2027', tierId: 'general', stock: 300, batchSize: 50, windowMs: 15 * 60_000, opensAt: now + 3 * 60_000, waitingRoomAt: now, audience: 'general' });
    createDrop({ id: 'demo-galaxia-community', title: 'Galaxia 2027 VIP — Community Early Access', eventSlug: 'galaxia-2027', tierId: 'vip', stock: 200, batchSize: 50, opensAt: now + 5 * 60_000, waitingRoomAt: now, audience: 'community' });
    createDrop({ id: 'demo-retrograde-presale', title: 'Retrograde 2027 — Presale cu înscriere', eventSlug: 'retrograde-2027', tierId: 'general', stock: 500, batchSize: 100, registrationUntil: now + 60 * 60_000, waitingRoomAt: now + 60 * 60_000, opensAt: now + 65 * 60_000, audience: 'presale' });
  }

  const identityOf = (req) => {
    const user = readUser(req);
    if (user) return { id: `u:${user.id}`, user, email: user.email };
    const email = str(req.body?.email || req.query?.email, 160).toLowerCase();
    if (email && EMAIL_RE.test(email)) return { id: `e:${email}`, user: null, email };
    return null;
  };

  const eligibility = (drop, ident) => {
    if (drop.audience === 'general') return { ok: true };
    if (!ident?.user) return { ok: false, reason: 'Ai nevoie de cont pentru acest acces.' };
    if (drop.audience === 'presale') return drop.registrations.has(ident.id) ? { ok: true } : { ok: false, reason: 'Doar cei înscriși la presale pot intra în această coadă.' };
    const u = ident.user;
    const reasons = [isPastAttendee(u) && 'participant la ediția anterioară', u.newsletter && 'abonat la newsletter', u.annualPass && 'posesor Annual Pass', u.presalePriority && 'prioritate din pass-ul viu'].filter(Boolean);
    return reasons.length ? { ok: true, reasons } : { ok: false, reason: 'Early access este pentru participanții de anul trecut, abonații la newsletter și posesorii Annual Pass.' };
  };

  const getDrop = (req, res) => {
    const d = dm.get(req.params.id);
    if (!d) fail(res, 404, 'Vânzarea nu a fost găsită.');
    return d;
  };

  r.get('/drops', (_req, res) => res.json(dm.list().filter((d) => !d.loadtest).map((d) => d.summary())));

  r.get('/drops/:id', (req, res) => {
    const d = getDrop(req, res);
    if (!d) return;
    const ident = identityOf(req);
    res.json({ ...d.summary(), registered: ident ? d.registrations.has(ident.id) : false, eligibility: eligibility(d, ident) });
  });

  r.post('/drops/:id/register', requireUser, (req, res) => {
    const d = getDrop(req, res);
    if (!d) return;
    if (d.audience !== 'presale') return fail(res, 400, 'Această vânzare nu are înscriere.');
    if (d.openedAt) return fail(res, 409, 'Înscrierile s-au închis.');
    d.registrations.add(`u:${req.user.id}`);
    res.json({ ok: true, registrations: d.registrations.size });
  });

  r.post('/drops/:id/join', (req, res) => {
    const d = getDrop(req, res);
    if (!d) return;
    const phase = d.phase();
    if (phase === 'registration' || phase === 'scheduled') {
      return fail(res, 409, `Coada se deschide la ${new Date(d.waitingRoomAt).toLocaleString('ro-RO')}.${phase === 'registration' ? ' Până atunci, înscrie-te la presale.' : ''}`);
    }
    const ident = identityOf(req);
    if (!ident) return fail(res, 400, 'Intră în cont sau introdu un email ca să intri în coadă.');
    const el = eligibility(d, ident);
    if (!el.ok) return fail(res, 403, el.reason);
    try {
      const { entry, event, previousPosition } = d.join(ident.id, str(req.body?.token, 64) || null);
      res.json({ ...d.status(entry), event, previousPosition });
    } catch (e) {
      fail(res, e.status || 400, e.message);
    }
  });

  const entryOf = (d, req, res) => {
    const token = str(req.body?.token || req.query?.token, 64);
    const e = d.entries.get(token);
    if (!e) fail(res, 404, 'Nu mai ești în coadă (ai dat refresh sau sesiunea a expirat). Reintră — poziția se re-trage la sorți.');
    return e;
  };

  r.get('/drops/:id/status', (req, res) => {
    const d = getDrop(req, res);
    if (!d) return;
    const e = entryOf(d, req, res);
    if (e) res.json(d.status(e));
  });

  r.post('/drops/:id/hold', (req, res) => {
    const d = getDrop(req, res);
    if (!d) return;
    const e = entryOf(d, req, res);
    if (!e) return;
    try {
      res.json({ ...d.hold(e, Number(req.body?.qty)), status: d.status(e) });
    } catch (err) {
      fail(res, err.status || 400, err.message, err.soldout ? { soldOut: true } : undefined);
    }
  });

  r.post('/drops/:id/purchase', (req, res) => {
    const d = getDrop(req, res);
    if (!d) return;
    const e = entryOf(d, req, res);
    if (!e) return;
    if (d.loadtest && req.body?.simulateFail) return fail(res, 402, 'Plata a fost refuzată de bancă. Încearcă din nou.');
    const user = readUser(req);
    const email = user?.email || (e.identity.startsWith('e:') ? e.identity.slice(2) : null);
    if (!email) return fail(res, 400, 'Lipsește emailul pentru bilete.');
    let qty;
    try {
      qty = d.commit(e);
    } catch (err) {
      return fail(res, err.status || 400, err.message);
    }
    const et = findEventTier(d.eventSlug, d.tierId);
    const inv = inventory(et.ev, d.tierId);
    const order = createPaidOrder({
      source: d.loadtest ? 'loadtest' : 'drop',
      user,
      customer: { email, firstName: user?.firstName || str(req.body?.firstName, 60) || 'Fan', lastName: user?.lastName || str(req.body?.lastName, 60) || 'NIBIRU', phone: user?.phone || '', country: 'România', city: '', county: '' },
      lines: [{ type: 'event', slug: d.eventSlug, title: et.ev.title, tierId: d.tierId, tierName: d.tierName, date: null, start: et.ev.start, end: et.ev.end, time: et.ev.time, qty, unitPrice: d.price, total: d.price * qty, commissionable: true }],
      holds: [{ invId: inv.id, qty }],
      extra: { dropId: d.id, ...(d.tenant ? { tenant: d.tenant } : {}) },
    });
    res.json({ ok: true, qty, orderId: order.id, number: order.number, status: d.status(e) });
  });

  r.post('/drops/:id/leave', (req, res) => {
    const d = getDrop(req, res);
    if (!d) return;
    const e = d.entries.get(str(req.body?.token, 64));
    if (e) d.leave(e);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ gestionare (platformă și organizator)
  // scope(req) → { tenant, allows(eventSlug), audiences }
  function registerManage(base, guard, scope) {
  const own = (req, res) => {
    const d = getDrop(req, res);
    if (d && !scope(req).allows(d.eventSlug)) {
      fail(res, 404, 'Vânzarea nu a fost găsită.');
      return null;
    }
    return d;
  };
  r.post(base, guard, (req, res) => {
    const b = req.body || {};
    const s = scope(req);
    if (!s.allows(b.eventSlug)) return fail(res, 404, 'Evenimentul nu există.');
    try {
      const now = Date.now();
      const opensAt = now + Math.max(0, Number(b.opensInMs ?? 60_000));
      const d = createDrop({
        title: str(b.title, 120) || undefined,
        eventSlug: b.eventSlug,
        tierId: b.tierId,
        price: b.price != null ? Number(b.price) : undefined,
        stock: Math.max(1, Number(b.stock) || 1000),
        batchSize: Math.max(1, Number(b.batchSize) || 1000),
        admission: b.admission === 'waves' ? 'waves' : 'rolling',
        windowMs: Math.max(5_000, Number(b.windowMs) || 15 * 60_000),
        maxPerUser: Math.max(1, Math.min(10, Number(b.maxPerUser) || 4)),
        audience: s.audiences.includes(b.audience) ? b.audience : 'general',
        tenant: s.tenant || null,
        opensAt,
        waitingRoomAt: b.waitingRoomInMs != null ? now + Number(b.waitingRoomInMs) : now,
        registrationUntil: b.registrationMs ? now + Number(b.registrationMs) : null,
        loadtest: !s.tenant && Boolean(b.loadtest),
      });
      res.status(201).json(d.adminStats());
    } catch (e) {
      fail(res, e.status || 400, e.message);
    }
  });

  r.get(base, guard, (req, res) => {
    const s = scope(req);
    res.json(dm.list().filter((d) => s.allows(d.eventSlug) && (!s.tenant || !d.loadtest)).map((d) => d.adminStats()));
  });
  r.get(`${base}/:id`, guard, (req, res) => {
    const d = own(req, res);
    if (d) res.json(d.adminStats());
  });
  r.post(`${base}/:id/open`, guard, (req, res) => {
    const d = own(req, res);
    if (!d) return;
    d.registrationUntil = null;
    d.waitingRoomAt = Math.min(d.waitingRoomAt, Date.now());
    d.opensAt = Date.now();
    res.json(d.adminStats());
  });
  r.post(`${base}/:id/close`, guard, (req, res) => {
    const d = own(req, res);
    if (!d) return;
    d.closed = true;
    res.json(d.adminStats());
  });
  }

  registerManage('/admin/drops', requireAdmin, () => ({ allows: () => true, audiences: ['general', 'presale', 'community'] }));
  // organizatorul: doar evenimentele lui; „community” ține de istoricul NIBIRU, deci nu e disponibil
  registerManage('/org/:slug/drops', requireOrg('manager'), (req) => ({ tenant: req.tenant.slug, allows: (slug) => req.tenant.eventSlugs.includes(slug), audiences: ['general', 'presale'] }));

  return r;
}
