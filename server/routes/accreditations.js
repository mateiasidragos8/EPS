// Acreditări: formular public de cerere, aprobare / import / emitere în panou, acreditările mele, scanare pe zone.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid, EMAIL_RE } from '../lib/http.js';
import { requireAdmin, requireUser, readUser } from '../lib/auth.js';
import { requireOrg } from '../lib/organizers.js';
import { accConfig, saveAccConfig, issueAccreditation, holderView, scanAny, allZones } from '../lib/accreditations.js';

const HEX = /^#[0-9a-f]{6}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);

export default function accreditations(ctx) {
  const r = Router();
  const anyEvent = (slug) => ctx.events.find((e) => e.slug === slug);
  const eventOf = (slug) => ctx.events.find((e) => e.slug === slug && (['festival', 'arena', 'seated', 'berarie', 'center-stage'].includes(e.category) || e.org));
  const accEvents = () => ctx.events.filter((e) => ['festival', 'arena', 'seated'].includes(e.category) && !e.org);
  const configured = (slug) => Boolean(store.find('integrations', (x) => x.id === `acc-config:${slug}`));

  // ------------------------------------------------------------------ public
  r.get('/accreditations', (_req, res) => {
    res.json([...accEvents(), ...ctx.events.filter((e) => e.org && configured(e.slug))].map((e) => ({ slug: e.slug, title: e.title, start: e.start, end: e.end, palette: e.palette, open: accConfig(e.slug).categories.filter((c) => c.open).map((c) => c.name) })).filter((e) => e.open.length));
  });

  r.get('/accreditations/:slug/form', (req, res) => {
    const ev = eventOf(req.params.slug);
    if (!ev) return fail(res, 404, 'Evenimentul nu există.');
    const cfg = accConfig(ev.slug);
    res.json({ event: { slug: ev.slug, title: ev.title, start: ev.start, end: ev.end, palette: ev.palette }, categories: cfg.categories.filter((c) => c.open).map((c) => ({ id: c.id, name: c.name, color: c.color, zones: c.zones.map((z) => cfg.zones.find((x) => x.id === z)?.name || z) })) });
  });

  r.post('/accreditations/:slug/apply', (req, res) => {
    const ev = eventOf(req.params.slug);
    if (!ev) return fail(res, 404, 'Evenimentul nu există.');
    const b = req.body || {};
    const cat = accConfig(ev.slug).categories.find((c) => c.id === b.category && c.open);
    const name = str(b.name, 100);
    const email = str(b.email, 120).toLowerCase();
    const fields = {};
    if (!cat) fields.category = 'Alege categoria';
    if (name.length < 3) fields.name = 'Numele complet';
    if (!EMAIL_RE.test(email)) fields.email = 'Email invalid';
    if (cat?.id === 'press' && !str(b.organization, 120)) fields.organization = 'Publicația pentru care scrii';
    if (!b.consent) fields.consent = 'Acordul este necesar';
    if (Object.keys(fields).length) return fail(res, 422, 'Verifică datele din formular.', fields);
    if (store.find('accRequests', (x) => x.eventSlug === ev.slug && x.email === email && x.status === 'pending')) return fail(res, 409, 'Ai deja o cerere în așteptare pentru acest eveniment.');
    if (store.find('accreditations', (x) => x.eventSlug === ev.slug && x.email === email && x.status === 'active')) return fail(res, 409, 'Ai deja o acreditare activă pentru acest eveniment.');
    const user = readUser(req);
    const reqDoc = store.insert('accRequests', {
      id: uid(), eventSlug: ev.slug, category: cat.id, name, email, userId: user?.id || null, phone: str(b.phone, 30), organization: str(b.organization, 120), role: str(b.role, 80),
      links: str(b.links, 400), motivation: str(b.motivation, 1500), status: 'pending', createdAt: new Date().toISOString(),
    });
    res.status(201).json({ id: reqDoc.id, status: reqDoc.status });
  });

  // ------------------------------------------------------------------ titular
  r.get('/me/accreditations', requireUser, (req, res) => {
    const email = req.user.email.toLowerCase();
    res.json({
      accreditations: store.filter('accreditations', (a) => (a.userId === req.user.id || a.email === email) && a.status !== 'deleted').map(holderView),
      requests: store.filter('accRequests', (x) => (x.userId === req.user.id || x.email === email) && x.status !== 'approved').map((x) => ({ id: x.id, eventSlug: x.eventSlug, event: eventOf(x.eventSlug)?.title, category: accConfig(x.eventSlug).categories.find((c) => c.id === x.category)?.name, status: x.status, note: x.note || null, createdAt: x.createdAt })),
    });
  });

  // ------------------------------------------------------------------ scanare (porți)
  r.get('/scanner/zones', requireAdmin, (_req, res) => res.json(allZones()));
  r.post('/scan', requireAdmin, (req, res) => {
    const result = scanAny(req.body?.payload, { gate: str(req.body?.gate, 60) || 'Intrare principală', zone: str(req.body?.zone, 40) || 'general' });
    res.status(result.ok ? 200 : 409).json(result.ok ? result : { ...result, error: result.message });
  });

  // ------------------------------------------------------------------ gestionare (platformă și organizator)
  // Același set de rute pentru panoul platformei (/admin/accreditations, toate evenimentele) și pentru portalul
  // organizatorului (/org/<magazin>/accreditations, doar evenimentele lui).
  function registerManage(base, guard, listFn, allowFn) {
    const evOf = (req, slug) => (slug && allowFn(req, slug) ? anyEvent(slug) : null);

    r.get(base, guard, (req, res) => {
      const events = listFn(req).map((e) => ({ slug: e.slug, title: e.title }));
      const pendingBy = (slug) => store.filter('accRequests', (x) => x.eventSlug === slug && x.status === 'pending').length;
      const busiest = [...events].sort((a, b) => pendingBy(b.slug) - pendingBy(a.slug))[0];
      const ev = evOf(req, req.query.event) || (busiest && pendingBy(busiest.slug) ? evOf(req, busiest.slug) : null) || listFn(req).find((e) => e.category === 'festival') || evOf(req, events[0]?.slug);
      if (!ev) return res.json({ events, event: null });
      const cfg = accConfig(ev.slug);
      const list = store.filter('accreditations', (a) => a.eventSlug === ev.slug && a.status !== 'deleted');
      const scans = store.filter('accScans', (s) => s.eventSlug === ev.slug);
      const since = Date.now() - 12 * 3_600_000;
      const insideByZone = {};
      const lastOk = new Map();
      for (const s of scans) if (s.ok && Date.parse(s.at) > since) lastOk.set(`${s.refId}`, s);
      for (const s of lastOk.values()) insideByZone[s.zone] = (insideByZone[s.zone] || 0) + 1;
      res.json({
        events,
        event: { slug: ev.slug, title: ev.title, start: ev.start, end: ev.end },
        config: cfg,
        stats: {
          active: list.filter((a) => a.status === 'active').length,
          revoked: list.filter((a) => a.status === 'revoked').length,
          pending: store.filter('accRequests', (x) => x.eventSlug === ev.slug && x.status === 'pending').length,
          byCategory: cfg.categories.map((c) => ({ id: c.id, name: c.name, color: c.color, count: list.filter((a) => a.category === c.id && a.status === 'active').length })),
          insideByZone: cfg.zones.map((z) => ({ id: z.id, name: z.name, count: insideByZone[z.id] || 0 })),
          deniedToday: scans.filter((s) => !s.ok && s.at.slice(0, 10) === new Date().toISOString().slice(0, 10)).length,
        },
        requests: store.filter('accRequests', (x) => x.eventSlug === ev.slug).sort((a, b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1) || b.createdAt.localeCompare(a.createdAt)).slice(0, 60),
        accreditations: list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((a) => ({ id: a.id, code: a.code, name: a.name, email: a.email, organization: a.organization, role: a.role, category: a.category, zones: a.zones, status: a.status, source: a.source, validFrom: a.validFrom, validTo: a.validTo, createdAt: a.createdAt, lastScan: scans.filter((s) => s.refId === a.id).at(-1) || null })),
        scans: scans.slice(-40).reverse(),
      });
    });

    r.put(`${base}/:ev/config`, guard, (req, res) => {
      const ev = evOf(req, req.params.ev);
      if (!ev) return fail(res, 404, 'Evenimentul nu există.');
      const b = req.body || {};
      const zones = (Array.isArray(b.zones) ? b.zones : []).slice(0, 20).map((z, i) => ({ id: slugify(z.id || z.name) || `zona-${i + 1}`, name: str(z.name, 40) || `Zona ${i + 1}`, color: HEX.test(z.color) ? z.color : '#94a3b8' }));
      if (!zones.length) return fail(res, 422, 'Adaugă cel puțin o zonă.');
      if (new Set(zones.map((z) => z.id)).size !== zones.length) return fail(res, 422, 'Două zone au același cod.');
      const ids = new Set(zones.map((z) => z.id));
      const categories = (Array.isArray(b.categories) ? b.categories : []).slice(0, 20).map((c, i) => ({ id: slugify(c.id || c.name) || `cat-${i + 1}`, name: str(c.name, 40) || `Categoria ${i + 1}`, color: HEX.test(c.color) ? c.color : '#7c5cff', zones: (Array.isArray(c.zones) ? c.zones : []).filter((z) => ids.has(z)), open: Boolean(c.open) }));
      if (!categories.length) return fail(res, 422, 'Adaugă cel puțin o categorie.');
      // zonele șterse dispar și din acreditările existente
      for (const a of store.filter('accreditations', (x) => x.eventSlug === ev.slug)) a.zones = a.zones.filter((z) => ids.has(z));
      res.json(saveAccConfig(ev.slug, { zones, categories }));
    });

    r.post(`${base}/:ev/requests/:id`, guard, (req, res) => {
      const ev = evOf(req, req.params.ev);
      const rq = store.find('accRequests', (x) => x.id === req.params.id && x.eventSlug === req.params.ev);
      if (!ev || !rq) return fail(res, 404, 'Cererea nu există.');
      if (rq.status !== 'pending') return fail(res, 409, 'Cererea a fost deja procesată.');
      if (req.body?.action === 'reject') {
        Object.assign(rq, { status: 'rejected', note: str(req.body?.note, 300) || null, decidedAt: new Date().toISOString() });
        store.insert('notifications', { id: uid(), userId: rq.userId, email: rq.email, title: 'Cererea de acreditare nu a fost aprobată', body: `${ev.title}${rq.note ? `: ${rq.note}` : '.'}`, link: '/profil#acreditari', read: false, at: new Date().toISOString() });
        store.touch();
        return res.json(rq);
      }
      try {
        const acc = issueAccreditation({ event: ev, category: req.body?.category || rq.category, zones: req.body?.zones, name: rq.name, email: rq.email, organization: rq.organization, role: rq.role, source: 'request', requestId: rq.id, userId: rq.userId });
        Object.assign(rq, { status: 'approved', accreditationId: acc.id, decidedAt: new Date().toISOString() });
        store.touch();
        res.json({ request: rq, accreditation: acc.code });
      } catch (e) {
        fail(res, 422, e.message);
      }
    });

    r.post(`${base}/:ev/issue`, guard, (req, res) => {
      const ev = evOf(req, req.params.ev);
      if (!ev) return fail(res, 404, 'Evenimentul nu există.');
      const b = req.body || {};
      const email = str(b.email, 120).toLowerCase();
      if (str(b.name, 100).length < 3 || !EMAIL_RE.test(email)) return fail(res, 422, 'Nume și email valid.', { name: 'Obligatoriu', email: 'Obligatoriu' });
      if ((b.validFrom && !DATE.test(b.validFrom)) || (b.validTo && !DATE.test(b.validTo))) return fail(res, 422, 'Date invalide.');
      try {
        const u = store.find('users', (x) => x.email === email);
        const a = issueAccreditation({ event: ev, category: b.category, zones: b.zones, name: str(b.name, 100), email, organization: str(b.organization, 120), role: str(b.role, 80), validFrom: b.validFrom, validTo: b.validTo, source: 'manual', userId: u?.id || null });
        store.touch();
        res.status(201).json({ id: a.id, code: a.code });
      } catch (e) {
        fail(res, 422, e.message);
      }
    });

    // Import listă: o persoană pe linie — nume, email, categorie, organizație, rol
    r.post(`${base}/:ev/import`, guard, (req, res) => {
      const ev = evOf(req, req.params.ev);
      if (!ev) return fail(res, 404, 'Evenimentul nu există.');
      const cfg = accConfig(ev.slug);
      const lines = String(req.body?.rows || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 2000);
      const created = [];
      const errors = [];
      lines.forEach((line, i) => {
        const [name, email, category, organization = '', role = ''] = line.split(/[,;\t]/).map((x) => x.trim());
        if (i === 0 && /^nume$/i.test(name)) return; // antet
        const cat = cfg.categories.find((c) => c.id === slugify(category) || c.name.toLowerCase() === String(category || '').toLowerCase());
        if (!name || !EMAIL_RE.test(email || '')) return errors.push({ line: i + 1, error: 'nume sau email lipsă/invalid' });
        if (!cat) return errors.push({ line: i + 1, error: `categoria „${category || ''}” nu există` });
        if (store.find('accreditations', (a) => a.eventSlug === ev.slug && a.email === email.toLowerCase() && a.status === 'active')) return errors.push({ line: i + 1, error: `${email} are deja acreditare` });
        const u = store.find('users', (x) => x.email === email.toLowerCase());
        created.push(issueAccreditation({ event: ev, category: cat.id, name, email, organization, role, source: 'import', userId: u?.id || null }).code);
      });
      store.touch();
      res.json({ created: created.length, errors });
    });

    r.patch(`${base}/item/:id`, guard, (req, res) => {
      const a = store.find('accreditations', (x) => x.id === req.params.id);
      if (!a || !allowFn(req, a.eventSlug)) return fail(res, 404, 'Acreditarea nu există.');
      const b = req.body || {};
      const ids = new Set(accConfig(a.eventSlug).zones.map((z) => z.id));
      if (Array.isArray(b.zones)) a.zones = b.zones.filter((z) => ids.has(z));
      if (b.status === 'revoked') Object.assign(a, { status: 'revoked', revokedReason: str(b.reason, 200) || null, revokedAt: new Date().toISOString() });
      if (b.status === 'active') Object.assign(a, { status: 'active', revokedReason: null });
      store.touch();
      res.json({ id: a.id, status: a.status, zones: a.zones });
    });
  }

  registerManage('/admin/accreditations', requireAdmin, () => accEvents(), () => true);
  registerManage(
    '/org/:slug/accreditations',
    requireOrg('manager'),
    (req) => req.tenant.eventSlugs.map((s) => anyEvent(s)).filter(Boolean),
    (req, slug) => req.tenant.eventSlugs.includes(slug),
  );

  return r;
}
