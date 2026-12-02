// Statistici în timp real pentru organizatori.
// Tracking first-party (fără terți): vizite, vizualizări de eveniment, adăugări în coș, checkout — trimise de
// browser doar cu acordul pentru statistici. Vânzările vin direct din comenzi. Calculul e în lib/analytics.js
// (același pentru panoul platformei și pentru portalul organizatorului).
import { Router } from 'express';
import { store } from '../lib/store.js';
import { str } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { computeAnalytics } from '../lib/analytics.js';

const TYPES = new Set(['page_view', 'event_view', 'add_to_cart', 'checkout_start']);
const MAX_EVENTS = 100_000;

export default function analytics(ctx) {
  const r = Router();

  r.post('/t', (req, res) => {
    const b = req.body || {};
    if (!TYPES.has(b.e) || !b.v) return res.status(204).end();
    const ev = store.all('trackEvents');
    if (ev.length > MAX_EVENTS) ev.splice(0, ev.length - MAX_EVENTS);
    store.insert('trackEvents', { at: Date.now(), type: b.e, path: str(b.p, 200), slug: str(b.s, 120) || null, visitor: str(b.v, 64), source: str(b.u?.source, 60) || null, campaign: str(b.u?.campaign, 80) || null });
    res.status(204).end();
  });

  r.get('/admin/analytics', requireAdmin, (req, res) => {
    res.json(computeAnalytics(ctx, { range: req.query.range, event: str(req.query.event, 120) || null, tenant: str(req.query.tenant, 40) || null, includeLoadtest: req.query.loadtest === '1' }));
  });

  return r;
}
