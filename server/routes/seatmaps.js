import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { requireOrg } from '../lib/organizers.js';
import { eventSeatmap, expandSeats, seatStatus, bestSeats, capacityOf } from '../lib/seatmaps.js';
import { hallsFor, findHall, hallView, saveHall, mapFromHall, overlayOnto, layoutOf } from '../lib/halls.js';

const HEX = /^#[0-9a-f]{6}$/i;
const clampN = (v, min, max, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
};

/** Validează și curăță harta primită din editor. */
function sanitize(b) {
  const categories = (Array.isArray(b.categories) ? b.categories : []).slice(0, 12).map((c, i) => ({ id: str(c.id, 40) || `cat-${i}`, name: str(c.name, 40) || `Categoria ${i + 1}`, price: clampN(c.price, 0, 100_000, 0), color: HEX.test(c.color) ? c.color : '#7c5cff' }));
  if (!categories.length) throw new Error('Adaugă cel puțin o categorie de preț.');
  const catIds = new Set(categories.map((c) => c.id));
  const sections = (Array.isArray(b.sections) ? b.sections : []).slice(0, 40).map((s, i) => {
    const kind = s.kind === 'standing' ? 'standing' : 'seated';
    const base = { id: str(s.id, 40) || `sec-${i}`, name: str(s.name, 40) || `Secțiunea ${i + 1}`, kind, x: clampN(s.x, 0, 4000, 100), y: clampN(s.y, 0, 4000, 100), rotation: clampN(s.rotation, -180, 180, 0) };
    if (kind === 'standing') return { ...base, width: clampN(s.width, 40, 2000, 200), height: clampN(s.height, 40, 2000, 120), capacity: clampN(s.capacity, 0, 100_000, 100), category: catIds.has(s.category) ? s.category : categories[0].id };
    const seats = {};
    for (const [k, v] of Object.entries(s.seats || {})) {
      if (!/^[A-Z]{1,2}\d{1,3}$/.test(k) || !v) continue;
      const o = {};
      if (v.cat && catIds.has(v.cat)) o.cat = v.cat;
      if (v.off) o.off = true;
      if (v.acc) o.acc = true;
      if (v.blocked) o.blocked = true;
      if (Object.keys(o).length) seats[k] = o;
    }
    return { ...base, rows: clampN(s.rows, 1, 60, 5), seatsPerRow: clampN(s.seatsPerRow, 1, 80, 10), rowStart: /^[A-Z]$/.test(s.rowStart) ? s.rowStart : 'A', defaultCategory: catIds.has(s.defaultCategory) ? s.defaultCategory : categories[0].id, seats };
  });
  if (!sections.length) throw new Error('Adaugă cel puțin o secțiune.');
  const st = b.stage || {};
  return { name: str(b.name, 80) || 'Hartă nouă', width: clampN(b.width, 400, 4000, 1000), height: clampN(b.height, 300, 4000, 700), stage: { x: clampN(st.x, 0, 4000, 300), y: clampN(st.y, 0, 4000, 30), w: clampN(st.w, 40, 4000, 400), h: clampN(st.h, 20, 1000, 60), label: str(st.label, 30) || 'SCENA' }, categories, sections };
}

const publicMap = (m) => ({ id: m.id, name: m.name, width: m.width, height: m.height, stage: m.stage, categories: m.categories, sections: m.sections });
// în editor: și sala din care vine harta (geometria e blocată pe sală)
const editorMap = (m) => ({ ...publicMap(m), capacity: capacityOf(m), hallId: m.hallId || null, locked: Boolean(m.locked), hallName: m.hallId ? findHall(m.hallId)?.name || null : null });

export default function seatmaps(ctx) {
  const r = Router();

  // ------------------------------------------------------------------ editor (platformă și organizator)
  // scope(req) → { events: [evenimente vizibile], ownsMap(m), tenant }
  function registerEditor(base, guard, scope) {
    r.get(base, guard, (req, res) => {
      const s = scope(req);
      res.json({
        maps: store.filter('seatmaps', s.ownsMap).map((m) => ({ id: m.id, name: m.name, updatedAt: m.updatedAt || m.createdAt, capacity: capacityOf(m), locked: Boolean(m.locked), events: store.filter('eventSeatmaps', (x) => x.seatmapId === m.id).map((x) => x.eventSlug) })),
        halls: hallsFor(s.tenant || null).filter((h) => h.layout && (s.tenant || h.public || h.owner === 'platform')).map(hallView),
        events: s.events.map((e) => ({ slug: e.slug, title: e.title, category: e.category, seatmapId: store.find('eventSeatmaps', (x) => x.eventSlug === e.slug)?.seatmapId || null })),
      });
    });
    const findMap = (req, res) => {
      const m = store.find('seatmaps', (x) => x.id === req.params.id);
      if (!m || !scope(req).ownsMap(m)) {
        fail(res, 404, 'Harta nu există.');
        return null;
      }
      return m;
    };
    r.get(`${base}/:id`, guard, (req, res) => {
      const m = findMap(req, res);
      if (m) res.json(editorMap(m));
    });
    r.post(base, guard, (req, res) => {
      try {
        // din biblioteca de săli: geometria vine din sală, organizatorul pictează doar categoriile
        if (req.body?.fromHall) {
          const hall = findHall(req.body.fromHall, scope(req).tenant || null);
          if (!hall?.layout) return fail(res, 404, 'Sala nu există sau nu are plan de locuri.');
          const m = mapFromHall(hall, { name: str(req.body.name, 80) || hall.name, categories: Array.isArray(req.body.categories) ? req.body.categories : null, tenant: scope(req).tenant || null });
          return res.status(201).json(editorMap(m));
        }
        const m = store.insert('seatmaps', { id: uid(), ...sanitize(req.body || {}), tenant: scope(req).tenant || null, createdAt: new Date().toISOString() });
        res.status(201).json(editorMap(m));
      } catch (e) {
        fail(res, 422, e.message);
      }
    });
    r.put(`${base}/:id`, guard, (req, res) => {
      const m = findMap(req, res);
      if (!m) return;
      try {
        let next = sanitize(req.body || {});
        // hartă pe o sală din bibliotecă: geometria rămâne a sălii (doar categoriile, prețurile și blocările se schimbă)
        if (m.locked && !req.body?.unlock) next = { ...next, ...overlayOnto(m, next), width: m.width, height: m.height, stage: m.stage };
        if (req.body?.unlock) m.locked = false;
        // locurile deja vândute nu pot dispărea din hartă
        const sold = store.filter('seatSales', (s) => s.status === 'sold' && store.find('eventSeatmaps', (x) => x.eventSlug === s.eventSlug && x.seatmapId === m.id));
        const ids = new Set(expandSeats(next).map((s) => s.id));
        const lost = sold.filter((s) => !s.seatId.endsWith(':GA') && !ids.has(s.seatId));
        if (lost.length) return fail(res, 409, `${lost.length} locuri vândute ar dispărea din hartă (ex. ${lost[0].seatId}). Păstrează-le sau mută vânzarea întâi.`);
        Object.assign(m, next, { updatedAt: new Date().toISOString() });
        store.touch();
        res.json(editorMap(m));
      } catch (e) {
        fail(res, 422, e.message);
      }
    });
    r.put(`${base}/:id/event`, guard, (req, res) => {
      const m = findMap(req, res);
      if (!m) return;
      const ev = scope(req).events.find((e) => e.slug === req.body?.eventSlug);
      if (!ev) return fail(res, 404, 'Evenimentul nu există.');
      if (store.find('seatSales', (s) => s.eventSlug === ev.slug && s.status === 'sold' && s.orderId !== 'demo') && store.find('eventSeatmaps', (x) => x.eventSlug === ev.slug && x.seatmapId !== m.id)) {
        return fail(res, 409, 'Evenimentul are deja locuri vândute pe altă hartă.');
      }
      if (ev.tiers?.length && store.filter('inventory', (i) => i.id.startsWith(`${ev.slug}:`)).some((i) => i.sold > 0)) {
        return fail(res, 409, 'Evenimentul are deja bilete vândute pe categorii; harta se poate atribui doar înainte de prima vânzare.');
      }
      store.remove('eventSeatmaps', (x) => x.eventSlug === ev.slug);
      store.insert('eventSeatmaps', { eventSlug: ev.slug, seatmapId: m.id });
      res.json({ ok: true });
    });
    // salvează geometria hărții ca sală: organizatorul o refolosește (privat), platforma o pune în bibliotecă
    r.post(`${base}/:id/hall`, guard, (req, res) => {
      const m = findMap(req, res);
      if (!m) return;
      const name = str(req.body?.name, 80) || m.name;
      const city = str(req.body?.city, 60);
      if (city.length < 2) return fail(res, 422, 'Orașul sălii e obligatoriu.', { city: 'Obligatoriu' });
      const tenant = scope(req).tenant || null;
      const h = saveHall({ name, city, address: str(req.body?.address, 120), layout: layoutOf(m), owner: tenant || 'platform', isPublic: !tenant });
      store.touch();
      res.status(201).json(hallView(h));
    });
  }

  registerEditor('/admin/seatmaps', requireAdmin, () => ({ events: ctx.events.filter((e) => !['center-stage'].includes(e.category) && !e.org), ownsMap: (m) => !m.tenant }));
  registerEditor('/org/:slug/seatmaps', requireOrg('manager'), (req) => {
    const events = req.tenant.eventSlugs.map((s) => ctx.events.find((e) => e.slug === s)).filter(Boolean);
    const slugs = new Set(req.tenant.eventSlugs);
    return {
      tenant: req.tenant.slug,
      events,
      ownsMap: (m) => m.tenant === req.tenant.slug || store.filter('eventSeatmaps', (x) => x.seatmapId === m.id).some((x) => slugs.has(x.eventSlug)),
    };
  });

  // ------------------------------------------------------------------ public (cumpărători)
  r.get('/events/:slug/seatmap', (req, res) => {
    const m = eventSeatmap(req.params.slug);
    if (!m) return fail(res, 404, 'Evenimentul nu are hartă de locuri.');
    const { taken, zones } = seatStatus(req.params.slug, m);
    const blocked = expandSeats(m).filter((s) => s.blocked).map((s) => s.id);
    res.json({ map: publicMap(m), taken: [...taken.keys(), ...blocked], zones });
  });

  r.post('/events/:slug/seats/best', (req, res) => {
    const m = eventSeatmap(req.params.slug);
    if (!m) return fail(res, 404, 'Evenimentul nu are hartă de locuri.');
    const count = clampN(req.body?.count, 1, 10, 2);
    const seats = bestSeats(req.params.slug, m, count, { maxPrice: Number(req.body?.maxPrice) || Infinity, accessible: Boolean(req.body?.accessible) });
    if (!seats.length) return fail(res, 409, `Nu mai sunt ${count} locuri alăturate${req.body?.maxPrice ? ' în bugetul ales' : ''}.`);
    res.json({ seats: seats.map((s) => s.id), labels: seats.map((s) => s.label), total: seats.reduce((t, s) => t + s.price, 0) });
  });

  return r;
}
