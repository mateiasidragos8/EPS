// Social Discovery — totul e opt-in: profilul e invizibil până îl activezi, locația nu se partajează aici.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { notify } from '../lib/orders.js';
import { DEMO_PROFILES, COMMUNITIES, GENRES } from '../data/platform.js';

const LOOKING = ['companions', 'ride', 'accommodation', 'group'];

// profiluri demo (utilizatori fictivi, marcați demo)
for (const [i, p] of DEMO_PROFILES.entries()) {
  if (!store.find('profiles', (x) => x.userId === `demo-${i}`)) store.insert('profiles', { userId: `demo-${i}`, visible: true, demo: true, communities: [], ...p });
}

const jaccard = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  return A.size + B.size ? inter / (A.size + B.size - inter) : 0;
};

export function matchScore(me, other) {
  const g = jaccard(me.genres, other.genres);
  const f = jaccard(me.festivals, other.festivals);
  const l = jaccard(me.lookingFor, other.lookingFor);
  const origin = me.origin && other.origin === me.origin ? 1 : me.country && other.country === me.country ? 0.4 : 0;
  return Math.round((g * 0.4 + f * 0.3 + l * 0.15 + origin * 0.15) * 100);
}

const publicProfile = (p) => ({ userId: p.userId, displayName: p.displayName, genres: p.genres, origin: p.origin, country: p.country, festivals: p.festivals, lookingFor: p.lookingFor, languages: p.languages, bio: p.bio, demo: Boolean(p.demo) });

export default function social(ctx) {
  const r = Router();

  r.get('/social/meta', (_req, res) => res.json({ genres: GENRES, lookingFor: LOOKING, festivals: ctx.events.filter((e) => e.category === 'festival').map((e) => ({ slug: e.slug, title: e.title })) }));

  r.get('/social/profile', requireUser, (req, res) => {
    const p = store.find('profiles', (x) => x.userId === req.user.id);
    const myFestivals = [...new Set(store.filter('tickets', (t) => t.ownerEmail === req.user.email && t.kind === 'event').map((t) => t.eventSlug))];
    res.json({ profile: p || null, suggestedFestivals: myFestivals });
  });

  r.put('/social/profile', requireUser, (req, res) => {
    const b = req.body || {};
    const data = {
      visible: Boolean(b.visible),
      displayName: str(b.displayName, 40) || `${req.user.firstName} ${req.user.lastName[0]}.`,
      genres: (Array.isArray(b.genres) ? b.genres : []).filter((g) => GENRES.includes(g)).slice(0, 8),
      origin: str(b.origin, 60),
      country: str(b.country, 40) || 'România',
      festivals: (Array.isArray(b.festivals) ? b.festivals : []).filter((s) => ctx.events.some((e) => e.slug === s)).slice(0, 10),
      lookingFor: (Array.isArray(b.lookingFor) ? b.lookingFor : []).filter((x) => LOOKING.includes(x)),
      languages: (Array.isArray(b.languages) ? b.languages : []).map((x) => str(x, 5)).slice(0, 5),
      bio: str(b.bio, 240),
    };
    let p = store.find('profiles', (x) => x.userId === req.user.id);
    if (p) Object.assign(p, data);
    else p = store.insert('profiles', { userId: req.user.id, communities: [], ...data });
    store.touch();
    res.json({ profile: p });
  });

  r.get('/social/matches', requireUser, (req, res) => {
    const me = store.find('profiles', (x) => x.userId === req.user.id);
    if (!me?.visible) return fail(res, 409, 'Activează-ți profilul ca să descoperi alți participanți (și ei să te poată vedea).');
    const conns = store.filter('connections', (c) => c.from === req.user.id || c.to === req.user.id);
    const list = store
      .filter('profiles', (p) => p.visible && p.userId !== req.user.id)
      .map((p) => {
        const c = conns.find((x) => x.from === p.userId || x.to === p.userId);
        return { ...publicProfile(p), score: matchScore(me, p), connection: c ? { id: c.id, status: c.status, incoming: c.to === req.user.id } : null };
      })
      .filter((p) => p.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 30);
    res.json(list);
  });

  r.post('/social/connect/:userId', requireUser, (req, res) => {
    const target = store.find('profiles', (p) => p.userId === req.params.userId && p.visible);
    if (!target) return fail(res, 404, 'Profil inexistent.');
    if (store.find('connections', (c) => (c.from === req.user.id && c.to === target.userId) || (c.to === req.user.id && c.from === target.userId))) return fail(res, 409, 'Cererea există deja.');
    // profilurile demo acceptă automat, ca fluxul să poată fi testat
    const c = store.insert('connections', { id: uid(), from: req.user.id, to: target.userId, status: target.demo ? 'accepted' : 'pending', note: str(req.body?.note, 200), messages: [], at: new Date().toISOString() });
    if (!target.demo) notify({ userId: target.userId }, 'Cerere nouă de conectare', `${req.user.firstName} vrea să vă cunoașteți înainte de festival.`, '/comunitate');
    res.status(201).json(c);
  });

  r.post('/social/connections/:id/accept', requireUser, (req, res) => {
    const c = store.find('connections', (x) => x.id === req.params.id && x.to === req.user.id);
    if (!c) return fail(res, 404, 'Cerere inexistentă.');
    c.status = 'accepted';
    store.touch();
    res.json(c);
  });

  r.get('/social/connections', requireUser, (req, res) => {
    const list = store.filter('connections', (c) => c.from === req.user.id || c.to === req.user.id).map((c) => {
      const otherId = c.from === req.user.id ? c.to : c.from;
      const p = store.find('profiles', (x) => x.userId === otherId);
      return { id: c.id, status: c.status, incoming: c.to === req.user.id, other: p ? publicProfile(p) : null, messages: c.status === 'accepted' ? c.messages : [] };
    });
    res.json(list);
  });

  r.post('/social/connections/:id/messages', requireUser, (req, res) => {
    const c = store.find('connections', (x) => x.id === req.params.id && (x.from === req.user.id || x.to === req.user.id));
    if (!c || c.status !== 'accepted') return fail(res, 409, 'Puteți vorbi după ce cererea e acceptată.');
    const text = str(req.body?.text, 500);
    if (!text) return fail(res, 422, 'Mesaj gol.');
    c.messages.push({ from: req.user.id, text, at: new Date().toISOString() });
    store.touch();
    res.json(c.messages);
  });

  // ------------------------------------------------------------------ comunități (tot anul)
  const members = (com) => store.filter('profiles', (p) => p.visible && (p.communities?.includes(com.id) || (com.match.festival && p.festivals.includes(com.match.festival)) || (com.match.genre && p.genres.includes(com.match.genre)) || (com.match.foreign && p.country && p.country !== 'România'))).length;

  r.get('/social/communities', (req, res) => {
    res.json(COMMUNITIES.map((c) => ({ ...c, members: members(c), posts: store.filter('posts', (p) => p.communityId === c.id).length })));
  });

  r.get('/social/communities/:id/posts', (req, res) => {
    const posts = store.filter('posts', (p) => p.communityId === req.params.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
    res.json(posts);
  });

  r.post('/social/communities/:id/posts', requireUser, (req, res) => {
    const com = COMMUNITIES.find((c) => c.id === req.params.id);
    if (!com) return fail(res, 404, 'Comunitate inexistentă.');
    const text = str(req.body?.text, 600);
    if (text.length < 2) return fail(res, 422, 'Scrie ceva.');
    const p = store.find('profiles', (x) => x.userId === req.user.id);
    const post = store.insert('posts', { id: uid(), communityId: com.id, userId: req.user.id, author: p?.displayName || `${req.user.firstName} ${req.user.lastName[0]}.`, text, at: new Date().toISOString() });
    res.status(201).json(post);
  });

  return r;
}
