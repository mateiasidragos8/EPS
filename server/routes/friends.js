// Găsește-ți prietenul în mulțime + generatorul de program personal.
// Locația se partajează doar cu prietenii acceptați, doar cât timp alegi tu (opt-in, cu expirare).
// Precizia la ultimii metri prin Bluetooth/UWB (ca Find My) necesită aplicația nativă — în browser
// folosim GPS + busolă + „flare” (ecranele clipesc la fel ca să vă vedeți în mulțime).
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { notify } from '../lib/orders.js';
import { demoTimetable, STAGES } from '../data/platform.js';

const WALK_M_PER_MIN = 60; // prin mulțime

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h < 12 ? h + 24 : h) * 60 + m; // după miezul nopții = continuarea serii
};

/** Weighted interval scheduling cu timp de mers între scene: maximizează preferințele fără suprapuneri. */
export function bestSchedule(sets, weightOf) {
  const items = sets
    .map((s) => ({ ...s, a: toMin(s.start), b: toMin(s.end), w: weightOf(s) }))
    .filter((s) => s.w > 0)
    .sort((x, y) => x.b - y.b);
  const dp = new Array(items.length).fill(0);
  const prev = new Array(items.length).fill(-1);
  for (let i = 0; i < items.length; i++) {
    let bestPrev = -1;
    let bestVal = 0;
    for (let j = 0; j < i; j++) {
      const walk = Math.hypot(STAGES[items[j].stage].x - STAGES[items[i].stage].x, STAGES[items[j].stage].y - STAGES[items[i].stage].y) / WALK_M_PER_MIN;
      if (items[j].b + walk <= items[i].a + 5 && dp[j] > bestVal) {
        bestVal = dp[j];
        bestPrev = j;
      }
    }
    dp[i] = items[i].w + bestVal;
    prev[i] = bestPrev;
  }
  let k = dp.reduce((bi, v, i, arr) => (v > arr[bi] ? i : bi), 0);
  const out = [];
  while (k >= 0 && items.length) {
    out.unshift(items[k]);
    k = prev[k];
  }
  return out.map((s, i) => ({ ...s, walkMin: i ? Math.round(Math.hypot(STAGES[out[i - 1].stage].x - STAGES[s.stage].x, STAGES[out[i - 1].stage].y - STAGES[s.stage].y) / WALK_M_PER_MIN) : 0 }));
}

export default function friends(ctx) {
  const r = Router();

  const myFriendships = (userId) => store.filter('friendships', (f) => f.a === userId || f.b === userId);

  r.get('/friends', requireUser, (req, res) => {
    const now = Date.now();
    const list = myFriendships(req.user.id).map((f) => {
      const otherId = f.a === req.user.id ? f.b : f.a;
      const other = store.find('users', (u) => u.id === otherId);
      const loc = f.status === 'accepted' ? store.find('locations', (l) => l.userId === otherId && new Date(l.shareUntil).getTime() > now) : null;
      return { id: f.id, status: f.status, incoming: f.b === req.user.id && f.status === 'pending', name: other ? `${other.firstName} ${other.lastName[0]}.` : '—', location: loc ? { lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy, at: loc.at } : null, sharing: Boolean(loc) };
    });
    const mine = store.find('locations', (l) => l.userId === req.user.id && new Date(l.shareUntil).getTime() > now);
    const flares = store.filter('notifications', (n) => n.userId === req.user.id && n.kind === 'flare' && !n.read && now - new Date(n.at).getTime() < 120_000);
    res.json({ code: req.user.friendCode, friends: list, sharingUntil: mine?.shareUntil || null, flares });
  });

  r.post('/friends/add', requireUser, (req, res) => {
    const code = str(req.body?.code, 10).toUpperCase();
    const other = store.find('users', (u) => u.friendCode === code);
    if (!other) return fail(res, 404, 'Cod de prieten inexistent.');
    if (other.id === req.user.id) return fail(res, 400, 'Acesta e codul tău.');
    if (myFriendships(req.user.id).some((f) => f.a === other.id || f.b === other.id)) return fail(res, 409, 'Sunteți deja conectați (sau cererea e în așteptare).');
    const f = store.insert('friendships', { id: uid(), a: req.user.id, b: other.id, status: 'pending', at: new Date().toISOString() });
    notify({ userId: other.id }, 'Cerere de prietenie', `${req.user.firstName} vrea să vă puteți găsi la festival.`, '/prieteni');
    res.status(201).json(f);
  });

  r.post('/friends/:id/accept', requireUser, (req, res) => {
    const f = store.find('friendships', (x) => x.id === req.params.id && x.b === req.user.id);
    if (!f) return fail(res, 404, 'Cerere inexistentă.');
    f.status = 'accepted';
    store.touch();
    res.json(f);
  });

  r.put('/friends/location', requireUser, (req, res) => {
    const { lat, lng } = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number' || Math.abs(lat) > 90 || Math.abs(lng) > 180) return fail(res, 422, 'Locație invalidă.');
    const minutes = Math.max(5, Math.min(12 * 60, Number(req.body?.shareMinutes) || 60));
    store.remove('locations', (l) => l.userId === req.user.id);
    const loc = store.insert('locations', { userId: req.user.id, lat, lng, accuracy: Number(req.body?.accuracy) || null, at: new Date().toISOString(), shareUntil: new Date(Date.now() + minutes * 60_000).toISOString() });
    res.json({ sharingUntil: loc.shareUntil });
  });

  r.delete('/friends/location', requireUser, (req, res) => {
    store.remove('locations', (l) => l.userId === req.user.id);
    res.json({ ok: true });
  });

  r.post('/friends/:id/flare', requireUser, (req, res) => {
    const f = store.find('friendships', (x) => x.id === req.params.id && x.status === 'accepted' && (x.a === req.user.id || x.b === req.user.id));
    if (!f) return fail(res, 404, 'Prieten inexistent.');
    const otherId = f.a === req.user.id ? f.b : f.a;
    const color = ['#ff2e88', '#d7ff3a', '#22d3ee', '#7c5cff'][Math.floor(Math.random() * 4)];
    store.insert('notifications', { id: uid(), userId: otherId, kind: 'flare', color, title: 'Flare!', body: `${req.user.firstName} te caută — ridică telefonul, ecranul clipește ${color}.`, read: false, at: new Date().toISOString() });
    res.json({ color });
  });

  r.post('/friends/flares/seen', requireUser, (req, res) => {
    for (const n of store.all('notifications')) if (n.userId === req.user.id && n.kind === 'flare') n.read = true;
    store.touch();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ program personal
  r.get('/schedule/:slug', (req, res) => {
    const ev = ctx.events.find((e) => e.slug === req.params.slug && e.category === 'festival');
    if (!ev) return fail(res, 404, 'Programul pe scene există doar pentru festivaluri.');
    res.json({ festival: ev.title, demo: true, stages: Object.keys(STAGES), sets: demoTimetable(ev) });
  });

  r.post('/schedule/:slug/generate', (req, res) => {
    const ev = ctx.events.find((e) => e.slug === req.params.slug && e.category === 'festival');
    if (!ev) return fail(res, 404, 'Festival inexistent.');
    const favorites = new Set((req.body?.favorites || []).map(String));
    const day = str(req.body?.day, 10);
    const sets = demoTimetable(ev).filter((s) => !day || s.day === day);
    const plan = bestSchedule(sets, (s) => (favorites.has(s.artist) ? 10 : 0) + (s.headliner ? 3 : 0) + (s.artist.startsWith('Resident') ? 0.5 : 1));
    res.json({ day: day || sets[0]?.day, plan, demo: true, favoritesCovered: plan.filter((p) => favorites.has(p.artist)).length, favoritesTotal: [...favorites].filter((f) => sets.some((s) => s.artist === f)).length });
  });

  r.put('/schedule/:slug', requireUser, (req, res) => {
    store.remove('schedules', (s) => s.userId === req.user.id && s.slug === req.params.slug);
    store.insert('schedules', { id: uid(), userId: req.user.id, slug: req.params.slug, sets: (req.body?.sets || []).slice(0, 60), at: new Date().toISOString() });
    res.json({ ok: true });
  });

  return r;
}
