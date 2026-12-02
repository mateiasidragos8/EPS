// Eveniment cu locuri numerotate (The Fool) + optimizatorul de locuri alăturate pentru Squad Mode.
// Locurile vin din harta editabilă a evenimentului (lib/seatmaps.js). Prețul diferă pe categorii
// (ex. centru vs. lateral), deci un grup cu bugete diferite poate sta împreună: cine are buget mai mare
// primește locurile mai scumpe din același bloc.
import { store } from './store.js';
import { eventSeatmap, expandSeats, seatStatus, seedDefaultSeatmap } from './seatmaps.js';

export const SEATED_SLUG = 'the-fool-stand-up-2027-07-03';

export const seatedEvents = [
  {
    slug: SEATED_SLUG,
    title: 'The Fool — Stand-up Night',
    subtitle: 'The Fool · locuri numerotate',
    category: 'seated',
    venue: 'the-fool',
    start: '2027-07-03',
    end: '2027-07-03',
    time: '21:00 — 23:00',
    priceFrom: 59,
    palette: ['#f9f871', '#ff9671', '#845ec2'],
    description: 'Seară de stand-up la The Fool, cu locuri numerotate. Îți alegi locurile pe hartă sau cumperi în grup și te așezăm lângă prieteni, chiar dacă aveți bugete diferite.',
    lineup: [],
    tiers: [],
    installments: false,
    seated: true,
  },
];

export function ensureSeatedSeed() {
  seedDefaultSeatmap(SEATED_SLUG);
}

/** Rândurile hărții (secțiune + rând), cu locurile în ordine, pentru optimizator. */
export function seatMap(eventSlug = SEATED_SLUG) {
  const map = eventSeatmap(eventSlug);
  if (!map) return [];
  const { taken } = seatStatus(eventSlug, map);
  const squadHeld = new Set(store.filter('squads', (s) => s.eventSlug === eventSlug && s.seats && s.status === 'planned').flatMap((s) => s.seats.map((x) => x.id)));
  const rows = new Map();
  for (const s of expandSeats(map)) {
    const k = `${s.sectionId}|${s.row}`;
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push(s);
  }
  return [...rows.values()].map((seats) => {
    seats.sort((a, b) => a.n - b.n);
    const section = map.sections.find((x) => x.id === seats[0].sectionId);
    const mid = (section.seatsPerRow + 1) / 2;
    return seats.map((s) => ({
      id: s.id,
      row: s.row,
      n: s.n,
      label: s.label,
      price: s.price,
      accessible: s.accessible,
      view: 10 - s.rowIndex * 1.2 - Math.abs(s.n - mid) * 0.4,
      taken: s.blocked || taken.has(s.id) || squadHeld.has(s.id),
    }));
  });
}

/**
 * Găsește un bloc de N locuri alăturate pe același rând care respectă bugetul fiecărui membru
 * și nevoile de accesibilitate, maximizând vizibilitatea și minimizând costul.
 * members: [{ id, name, maxSeatPrice, accessible }]
 */
export function bestAdjacentSeats(members, eventSlug = SEATED_SLUG) {
  const n = members.length;
  let best = null;
  for (const row of seatMap(eventSlug)) {
    for (let s = 0; s + n <= row.length; s++) {
      const block = row.slice(s, s + n);
      if (block.some((x) => x.taken)) continue;
      if (block.at(-1).n - block[0].n !== n - 1) continue; // fără culoar la mijloc
      const assign = matchMembers(members, block);
      if (!assign) continue;
      const cost = block.reduce((t, x) => t + x.price, 0);
      const view = block.reduce((t, x) => t + x.view, 0) / n;
      // nu „consuma” locuri accesibile pentru cine nu are nevoie, dacă există alternative
      const wasted = assign.filter((a) => a.seat.accessible && !members.find((m) => m.id === a.memberId)?.accessible).length;
      const score = view * 10 - cost / n / 10 - wasted * 15;
      if (!best || score > best.score) best = { score, cost, view: Math.round(view * 10) / 10, row: block[0].row, assign };
    }
  }
  return best;
}

// Potrivire greedy: întâi cei care au nevoie de loc accesibil, apoi bugetele crescător pe prețuri crescătoare.
function matchMembers(members, block) {
  const seats = [...block];
  const out = [];
  const needAcc = members.filter((m) => m.accessible);
  const rest = members.filter((m) => !m.accessible).sort((a, b) => a.maxSeatPrice - b.maxSeatPrice);
  for (const m of needAcc) {
    const i = seats.filter((x) => x.accessible && x.price <= m.maxSeatPrice).sort((a, b) => a.price - b.price)[0];
    if (!i) return null;
    seats.splice(seats.indexOf(i), 1);
    out.push({ memberId: m.id, name: m.name, seat: i });
  }
  const sorted = seats.sort((a, b) => a.price - b.price || Number(a.accessible) - Number(b.accessible));
  for (let k = 0; k < rest.length; k++) {
    const m = rest[k];
    const seat = sorted[k];
    if (!seat || seat.price > m.maxSeatPrice) return null;
    out.push({ memberId: m.id, name: m.name, seat });
  }
  return out.sort((a, b) => a.seat.n - b.seat.n);
}
