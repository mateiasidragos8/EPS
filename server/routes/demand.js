// Bring the Artist — demand first: fanii votează și fac rezervări condiționate (plătesc doar dacă
// concertul se confirmă). Organizatorii văd cererea reală înainte să investească.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid, normalize } from '../lib/http.js';
import { readUser, requireUser, requireAdmin } from '../lib/auth.js';
import { notify } from '../lib/orders.js';
import { CAMPAIGNS, CITIES } from '../data/platform.js';

export default function demand() {
  const r = Router();

  const all = () => [...CAMPAIGNS.map((c) => ({ ...c, status: store.find('campaigns', (x) => x.id === c.id)?.status || 'open' })), ...store.all('campaigns').filter((c) => !CAMPAIGNS.some((s) => s.id === c.id))];

  const view = (c, user) => {
    const votes = store.filter('votes', (v) => v.campaignId === c.id);
    const pledges = store.filter('pledges', (p) => p.campaignId === c.id && p.status !== 'cancelled');
    const pledgedTickets = (c.seedPledges || 0) + pledges.reduce((s, p) => s + p.qty, 0);
    const maxSum = (c.seedPledges || 0) * (c.seedAvgMax || 0) + pledges.reduce((s, p) => s + p.qty * p.maxPrice, 0);
    return {
      id: c.id,
      artist: c.artist,
      city: c.city,
      genre: c.genre,
      threshold: c.threshold,
      status: c.status || 'open',
      votes: (c.seedVotes || 0) + votes.length,
      pledgedTickets,
      avgMaxPrice: pledgedTickets ? Math.round(maxSum / pledgedTickets) : 0,
      progress: Math.min(100, Math.round((pledgedTickets / c.threshold) * 100)),
      voted: user ? votes.some((v) => v.userId === user.id) : false,
      myPledge: user ? pledges.find((p) => p.userId === user.id) || null : null,
      suggested: Boolean(c.suggestedBy),
    };
  };

  r.get('/demand', (req, res) => {
    const city = req.query.city;
    const user = readUser(req); // lista e publică; cu cont vezi și voturile / rezervările tale
    let list = all().map((c) => view(c, user));
    if (city) list = list.filter((c) => normalize(c.city) === normalize(city));
    res.json({ cities: CITIES, campaigns: list.sort((a, b) => b.votes - a.votes) });
  });

  r.post('/demand/:id/vote', requireUser, (req, res) => {
    const c = all().find((x) => x.id === req.params.id);
    if (!c) return fail(res, 404, 'Campanie inexistentă.');
    const existing = store.find('votes', (v) => v.campaignId === c.id && v.userId === req.user.id);
    if (existing) store.remove('votes', (v) => v === existing);
    else store.insert('votes', { id: uid(), campaignId: c.id, userId: req.user.id, at: new Date().toISOString() });
    res.json(view(c, req.user));
  });

  r.post('/demand/:id/pledge', requireUser, (req, res) => {
    const c = all().find((x) => x.id === req.params.id);
    if (!c) return fail(res, 404, 'Campanie inexistentă.');
    if (c.status !== 'open') return fail(res, 409, 'Campania nu mai acceptă rezervări.');
    const qty = Number(req.body?.qty);
    const maxPrice = Number(req.body?.maxPrice);
    if (!Number.isInteger(qty) || qty < 1 || qty > 6) return fail(res, 422, 'Rezervă 1–6 bilete.');
    if (!(maxPrice >= 20 && maxPrice <= 2000)) return fail(res, 422, 'Prețul maxim trebuie să fie între 20 și 2.000 RON.');
    store.remove('pledges', (p) => p.campaignId === c.id && p.userId === req.user.id);
    store.insert('pledges', { id: uid(), campaignId: c.id, userId: req.user.id, qty, maxPrice, status: 'conditional', at: new Date().toISOString() });
    res.json(view(c, req.user));
  });

  r.delete('/demand/:id/pledge', requireUser, (req, res) => {
    store.remove('pledges', (p) => p.campaignId === req.params.id && p.userId === req.user.id);
    const c = all().find((x) => x.id === req.params.id);
    res.json(c ? view(c, req.user) : { ok: true });
  });

  r.post('/demand', requireUser, (req, res) => {
    const artist = str(req.body?.artist, 80);
    const city = str(req.body?.city, 60);
    if (artist.length < 2 || !CITIES.includes(city)) return fail(res, 422, 'Scrie artistul și alege orașul.');
    const dup = all().find((c) => normalize(c.artist) === normalize(artist) && c.city === city);
    if (dup) return res.json(view(dup, req.user));
    const c = store.insert('campaigns', { id: `c-${uid().slice(0, 8)}`, artist, city, genre: str(req.body?.genre, 30) || '—', threshold: 500, status: 'open', suggestedBy: req.user.id, createdAt: new Date().toISOString() });
    store.insert('votes', { id: uid(), campaignId: c.id, userId: req.user.id, at: new Date().toISOString() });
    res.status(201).json(view(c, req.user));
  });

  // ------------------------------------------------------------------ organizator
  r.get('/admin/demand', requireAdmin, (_req, res) => {
    const list = all().map((c) => view(c));
    const byCity = {};
    for (const c of list) {
      byCity[c.city] ||= { city: c.city, votes: 0, pledgedTickets: 0, potential: 0 };
      byCity[c.city].votes += c.votes;
      byCity[c.city].pledgedTickets += c.pledgedTickets;
      byCity[c.city].potential += c.pledgedTickets * c.avgMaxPrice;
    }
    res.json({ campaigns: list.map((c) => ({ ...c, potentialRevenue: c.pledgedTickets * c.avgMaxPrice })).sort((a, b) => b.potentialRevenue - a.potentialRevenue), cities: Object.values(byCity).sort((a, b) => b.potential - a.potential) });
  });

  r.post('/admin/demand/:id/confirm', requireAdmin, (req, res) => {
    const c = all().find((x) => x.id === req.params.id);
    if (!c) return fail(res, 404, 'Campanie inexistentă.');
    const saved = store.find('campaigns', (x) => x.id === c.id);
    if (saved) saved.status = 'confirmed';
    else store.insert('campaigns', { id: c.id, status: 'confirmed' });
    const pledges = store.filter('pledges', (p) => p.campaignId === c.id && p.status === 'conditional');
    for (const p of pledges) {
      p.status = 'priority';
      const u = store.find('users', (x) => x.id === p.userId);
      if (u) u.presalePriority = true;
      notify({ userId: p.userId }, `${c.artist} vine în ${c.city}! 🎉`, `Concertul a fost confirmat datorită cererii fanilor. Ai acces prioritar la presale pentru ${p.qty} bilete, la maxim ${p.maxPrice} RON.`, '/presale');
    }
    store.touch();
    res.json({ ok: true, notified: pledges.length });
  });

  return r;
}
