// Memory Capsule — povestea ta de festival, generată automat (fără AI, deci fără costuri per utilizator).
// Pozele adăugate de utilizator rămân pe telefon: colajul se desenează în browser.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { demoTimetable } from '../data/platform.js';
import { badgesFor } from '../lib/tickets.js';

export default function memories(ctx) {
  const r = Router();

  const festivals = () => ctx.events.filter((e) => e.category === 'festival' && e.recap);

  r.get('/memories', requireUser, (req, res) => {
    const mine = new Set(store.filter('tickets', (t) => t.ownerEmail === req.user.email && t.scans.length).map((t) => t.eventSlug));
    res.json(festivals().map((f) => ({ slug: f.slug, title: f.title, short: f.short, palette: f.palette, attended: mine.has(f.slug), edition: 2026 })));
  });

  /**
   * Capsula pentru un festival. Folosește scanările reale ale biletelor dacă există; altfel
   * (`?demo=1`) generează o capsulă demo din ediția 2026, ca să se poată vedea experiența.
   */
  r.get('/memories/:slug', requireUser, (req, res) => {
    const f = festivals().find((x) => x.slug === req.params.slug);
    if (!f) return fail(res, 404, 'Festival inexistent.');
    const scans = store.filter('tickets', (t) => t.ownerEmail === req.user.email && t.eventSlug === f.slug).flatMap((t) => t.scans);
    if (!scans.length && req.query.demo !== '1') return fail(res, 404, 'Nu ai intrări scanate la acest festival. Încearcă varianta demo.');
    const timetable = demoTimetable({ ...f, start: f.recap.start, end: f.recap.end });
    const saved = store.find('schedules', (s) => s.userId === req.user.id && s.slug === f.slug);
    const daysAttended = scans.length ? [...new Set(scans.map((s) => s.at.slice(0, 10)))] : [...new Set(timetable.map((s) => s.day))];
    // artiștii văzuți: din programul salvat, altfel o selecție plauzibilă pe zilele prezente
    const seen = saved?.sets?.length
      ? saved.sets
      : daysAttended.flatMap((d, di) => timetable.filter((s) => s.day === d && !s.artist.startsWith('Resident')).filter((_, i) => (i + di) % 2 === 0));
    const artists = [...new Set(seen.map((s) => s.artist))];
    const stages = [...new Set(seen.map((s) => s.stage))];
    res.json({
      festival: f.title,
      short: f.short,
      edition: scans.length ? 2027 : 2026,
      demo: !scans.length,
      palette: f.palette,
      name: req.user.firstName,
      stats: { days: daysAttended.length, artists: artists.length, stages: stages.length, steps: 18_000 * daysAttended.length + artists.length * 1200 },
      headliner: artists[0] || null,
      artists,
      stages,
      playlist: artists.map((a) => ({ artist: a, spotify: `https://open.spotify.com/search/${encodeURIComponent(a)}` })),
      badges: badgesFor(req.user.email),
      moments: seen.slice(0, 6).map((s) => ({ day: s.day, time: s.start, artist: s.artist, stage: s.stage })),
    });
  });

  return r;
}
