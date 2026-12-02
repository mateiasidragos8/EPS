// Date demo pentru funcțiile de platformă: white label, Bring the Artist, comunitate, evenimente în alte orașe,
// program demo de festival (pentru generatorul de program și Memory Capsule).

// Magazine white label predefinite (subdomeniu = slug.BASE_DOMAIN; domeniul propriu se configurează din /admin).
export const TENANTS = [
  { slug: 'galaxia', name: 'Galaxia Festival', tagline: 'Reggaeton, EDM și pop la malul mării', eventSlugs: ['galaxia-2027'], palette: ['#ff4fd8', '#7b5cff', '#21d4fd'] },
  { slug: 'kpop', name: 'K-Pop Days', tagline: 'Cel mai mare festival K-Pop din Europa', eventSlugs: ['kpop-days-2027'], palette: ['#ff70a6', '#ffd670', '#7c3aed'] },
  { slug: 'rockdays', name: 'Rock Days', tagline: 'Două zile de rock pe malul mării', eventSlugs: ['rock-days-2027'], palette: ['#ff3c38', '#ff8c42', '#1b1b3a'] },
];

// Campanii „Bring the Artist” — cererea fanilor (artiști care au cântat deja la NIBIRU, în alte orașe).
export const CAMPAIGNS = [
  { id: 'c-subcarpati-craiova', artist: 'Subcarpați', city: 'Craiova', genre: 'Alternative', threshold: 800, seedVotes: 1240, seedPledges: 512, seedAvgMax: 120 },
  { id: 'c-irina-iasi', artist: 'Irina Rimes', city: 'Iași', genre: 'Pop', threshold: 1000, seedVotes: 1876, seedPledges: 904, seedAvgMax: 150 },
  { id: 'c-blackcoffee-cluj', artist: 'Black Coffee', city: 'Cluj-Napoca', genre: 'House', threshold: 1500, seedVotes: 2310, seedPledges: 1188, seedAvgMax: 260 },
  { id: 'c-phoenix-timisoara', artist: 'Phoenix', city: 'Timișoara', genre: 'Rock', threshold: 1200, seedVotes: 1502, seedPledges: 640, seedAvgMax: 140 },
  { id: 'c-taemin-bucuresti', artist: 'Taemin', city: 'București', genre: 'K-Pop', threshold: 3000, seedVotes: 5120, seedPledges: 2980, seedAvgMax: 420 },
  { id: 'c-theorose-craiova', artist: 'Theo Rose', city: 'Craiova', genre: 'Pop', threshold: 700, seedVotes: 980, seedPledges: 455, seedAvgMax: 110 },
  { id: 'c-ozuna-bucuresti', artist: 'Ozuna', city: 'București', genre: 'Reggaeton', threshold: 5000, seedVotes: 3890, seedPledges: 2210, seedAvgMax: 380 },
  { id: 'c-vama-brasov', artist: 'Vama', city: 'Brașov', genre: 'Pop-Rock', threshold: 600, seedVotes: 702, seedPledges: 280, seedAvgMax: 95 },
];

export const CITIES = ['București', 'Cluj-Napoca', 'Iași', 'Timișoara', 'Craiova', 'Constanța', 'Brașov', 'Costinești'];

export const GENRES = ['Pop', 'Rock', 'Techno', 'House', 'Hip-Hop', 'R&B', 'Reggaeton', 'K-Pop', 'EDM', 'Manele', 'Alternative', '90s', 'Jazz'];

// Profiluri demo (fictive) pentru Social Discovery.
export const DEMO_PROFILES = [
  { displayName: 'Andreea M.', genres: ['Techno', 'House'], origin: 'Cluj-Napoca', country: 'România', festivals: ['nebulax-2027', 'galaxia-2027'], lookingFor: ['companions', 'accommodation'], languages: ['ro', 'en'], bio: 'Vin pentru Nebula X, caut 2 oameni pentru un apartament.' },
  { displayName: 'Radu P.', genres: ['Rock', 'Alternative'], origin: 'Iași', country: 'România', festivals: ['rock-days-2027'], lookingFor: ['ride', 'group'], languages: ['ro'], bio: 'Plec cu mașina din Iași, 2 locuri libere.' },
  { displayName: 'Mina K.', genres: ['K-Pop', 'Pop'], origin: 'București', country: 'România', festivals: ['kpop-days-2027'], lookingFor: ['companions', 'group'], languages: ['ro', 'en', 'ko'], bio: 'Fan Taemin, căutăm grup pentru random play dance.' },
  { displayName: 'Lukas W.', genres: ['Techno', 'EDM'], origin: 'Viena', country: 'Austria', festivals: ['nebulax-2027'], lookingFor: ['companions'], languages: ['de', 'en'], bio: 'First time in Romania, looking for techno friends.' },
  { displayName: 'Ioana D.', genres: ['Pop', '90s'], origin: 'Timișoara', country: 'România', festivals: ['stardust-2027', 'galaxia-2027'], lookingFor: ['accommodation', 'group'], languages: ['ro', 'en'], bio: 'STARDUST cu gașca, ne mai trebuie 1 om la apartament.' },
  { displayName: 'Bogdan S.', genres: ['Hip-Hop', 'R&B'], origin: 'Craiova', country: 'România', festivals: ['retrograde-2027'], lookingFor: ['ride', 'companions'], languages: ['ro'], bio: 'Retrograde! Plec din Craiova vineri dimineață.' },
  { displayName: 'Elena V.', genres: ['Reggaeton', 'Pop', 'EDM'], origin: 'Chișinău', country: 'Moldova', festivals: ['galaxia-2027'], lookingFor: ['companions', 'accommodation'], languages: ['ro', 'ru', 'en'], bio: 'Galaxia, toate cele 4 zile.' },
  { displayName: 'Tomás R.', genres: ['House', 'Techno'], origin: 'Madrid', country: 'Spania', festivals: ['nebulax-2027'], lookingFor: ['group'], languages: ['es', 'en'], bio: 'Black Coffee forever.' },
  { displayName: 'Cristi N.', genres: ['Rock', 'Pop'], origin: 'Brașov', country: 'România', festivals: ['rock-days-2027', 'stardust-2027'], lookingFor: ['ride'], languages: ['ro'], bio: 'Am loc în mașină din Brașov.' },
  { displayName: 'Hana L.', genres: ['K-Pop'], origin: 'Sofia', country: 'Bulgaria', festivals: ['kpop-days-2027'], lookingFor: ['companions'], languages: ['bg', 'en'], bio: 'Coming from Sofia by bus!' },
];

// Comunități care trăiesc tot anul.
export const COMMUNITIES = [
  { id: 'nebulax', name: 'Nebula X Crew', kind: 'festival', match: { festival: 'nebulax-2027' } },
  { id: 'galaxia', name: 'Galaxia Family', kind: 'festival', match: { festival: 'galaxia-2027' } },
  { id: 'kpop', name: 'K-Pop Days Romania', kind: 'festival', match: { festival: 'kpop-days-2027' } },
  { id: 'techno', name: 'Techno Romania', kind: 'gen', match: { genre: 'Techno' } },
  { id: 'rock', name: 'Rock pe litoral', kind: 'gen', match: { genre: 'Rock' } },
  { id: 'international', name: 'International visitors', kind: 'țară', match: { foreign: true } },
];

/** Evenimente în alte orașe, cu date relative la azi — pentru asistentul AI („ce e azi în Craiova?”). */
export function cityEvents(today = new Date()) {
  const d = (offset) => {
    const x = new Date(today);
    x.setDate(x.getDate() + offset);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  const base = [
    ['jazz-in-parc-craiova', 'Jazz în Parcul Romanescu', 'Craiova', 'Parcul Nicolae Romanescu', 0, '19:00 — 22:00', 59, 'Jazz', ['#f9d423', '#e65c00', '#3b0a45']],
    ['stand-up-craiova', 'Stand-up Comedy Night', 'Craiova', 'Centrul Vechi', 0, '20:30 — 22:30', 69, 'Comedy', ['#ff9671', '#845ec2', '#2c1a4d']],
    ['techno-warehouse-craiova', 'Techno Warehouse', 'Craiova', 'Zona Industrială', 1, '23:00 — 05:00', 79, 'Techno', ['#00f5d4', '#00bbf9', '#3a0ca3']],
    ['concert-simfonic-bucuresti', 'Concert simfonic sub cerul liber', 'București', 'Parcul Herăstrău', 0, '20:00 — 22:00', 89, 'Clasic', ['#ffd3a5', '#fd6585', '#3a1c71']],
    ['indie-night-cluj', 'Indie Night', 'Cluj-Napoca', 'Centrul istoric', 0, '21:00 — 01:00', 49, 'Alternative', ['#3df5c2', '#2f8bff', '#40129b']],
    ['hip-hop-block-party-iasi', 'Hip-Hop Block Party', 'Iași', 'Palas', 2, '18:00 — 23:00', 69, 'Hip-Hop', ['#ffbe0b', '#fb5607', '#3a0ca3']],
    ['retro-party-timisoara', 'Retro 90s Party', 'Timișoara', 'Piața Victoriei', 3, '21:00 — 03:00', 55, '90s', ['#f9f871', '#ff9671', '#845ec2']],
  ];
  return base.map(([slug, title, city, place, off, time, price, genre, palette]) => ({
    slug,
    title,
    subtitle: `${city} · ${place}`,
    city,
    place,
    category: 'oras',
    venue: null,
    start: d(off),
    end: d(off),
    time,
    priceFrom: price,
    genre,
    palette,
    description: `${title} — ${place}, ${city}. Eveniment de pe platforma de ticketing (date demo).`,
    lineup: [],
    tiers: [
      { id: 'general', name: 'Acces general', price, perks: ['Acces la eveniment'] },
      { id: 'vip', name: 'VIP', price: Math.round(price * 2.2), perks: ['Loc în zona VIP', 'Băutură de bun venit'] },
    ],
    installments: false,
    demo: true,
  }));
}

// Scenă -> poziție (metri) pentru calculul timpului de mers între scene.
export const STAGES = {
  'Main Stage': { x: 760, y: 170 },
  'Galaxy Tent': { x: 560, y: 360 },
  'Beach Stage': { x: 720, y: 470 },
  'Forest Stage': { x: 250, y: 400 },
};

/** Program demo pe scene (marcat ca demo) generat din line-up-ul ediției precedente. */
export function demoTimetable(festival) {
  if (!festival?.recap) return [];
  const artists = [...festival.recap.lineup];
  const stages = Object.keys(STAGES);
  const days = [];
  for (let d = festival.start; d <= festival.end; ) {
    days.push(d);
    const x = new Date(`${d}T12:00:00`);
    x.setDate(x.getDate() + 1);
    d = x.toISOString().slice(0, 10);
  }
  const slots = {
    'Main Stage': [['19:00', '20:15'], ['20:30', '21:45'], ['22:00', '23:30'], ['23:45', '01:15']],
    'Galaxy Tent': [['18:30', '19:45'], ['20:00', '21:15'], ['21:30', '23:00']],
    'Beach Stage': [['18:00', '19:30'], ['22:15', '23:45']],
    'Forest Stage': [['19:30', '21:00'], ['23:00', '00:30']],
  };
  const sets = [];
  days.forEach((day, di) => {
    // fiecare artist o singură dată pe zi; restul sloturilor sunt DJ rezidenți
    const pool = artists.slice(di * 3).concat(artists.slice(0, di * 3));
    let k = 0;
    let resident = 1;
    stages.forEach((stage, si) => {
      slots[stage].forEach(([start, end], ki) => {
        const artist = k < pool.length ? pool[k++] : `Resident DJ ${resident++}`;
        sets.push({ id: `${day}-${si}-${ki}`, day, stage, start, end, artist, headliner: stage === 'Main Stage' && ki >= 2 });
      });
    });
  });
  return sets;
}
