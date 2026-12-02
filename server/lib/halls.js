// Biblioteca de săli.
//
// O sală = geometria unei locații (secțiuni cu rânduri și locuri, zone în picioare, scena), fără prețuri.
// Sălile publice sunt ale platformei, iar fiecare organizator își poate salva sălile lui (private).
// Pentru un eveniment, organizatorul alege sala și primește o hartă de locuri cu geometria copiată și
// blocată: își „pictează” doar categoriile de preț peste locuri. Copia nu se schimbă dacă sala e
// modificată ulterior, deci locurile vândute rămân valabile.
import { store } from './store.js';
import { uid } from './http.js';
import { expandSeats } from './seatmaps.js';

const r2 = (n) => Math.round(n * 100) / 100;
const COLORS = ['#ff2e88', '#7c5cff', '#22d3ee', '#3df5c2', '#d7ff3a', '#ff6a3d'];

/** Geometria unei hărți, fără categorii și fără blocările specifice unui eveniment. */
export function layoutOf(map) {
  return {
    width: map.width,
    height: map.height,
    stage: { ...map.stage },
    sections: map.sections.map((s) => {
      const base = { id: s.id, name: s.name, kind: s.kind, x: s.x, y: s.y, rotation: s.rotation || 0 };
      if (s.kind === 'standing') return { ...base, width: s.width, height: s.height, capacity: s.capacity };
      const seats = {};
      for (const [k, v] of Object.entries(s.seats || {})) {
        const o = {};
        if (v.off) o.off = true;
        if (v.acc) o.acc = true;
        if (Object.keys(o).length) seats[k] = o;
      }
      return { ...base, rows: s.rows, seatsPerRow: s.seatsPerRow, rowStart: s.rowStart || 'A', seats };
    }),
  };
}

/** Capacitatea sălii (locuri numerotate + în picioare, accesibile). */
export function hallCapacity(layout) {
  if (!layout) return null;
  const fake = { categories: [{ id: 'x', name: 'x', price: 0 }], sections: layout.sections.map((s) => (s.kind === 'standing' ? { ...s, category: 'x' } : { ...s, defaultCategory: 'x' })) };
  const seats = expandSeats(fake);
  const standing = layout.sections.filter((s) => s.kind === 'standing').reduce((t, s) => t + (s.capacity || 0), 0);
  return { seats: seats.length, standing, total: seats.length + standing, accessible: seats.filter((s) => s.accessible).length };
}

export const hallView = (h) => ({
  id: h.id,
  name: h.name,
  city: h.city,
  address: h.address || '',
  owner: h.owner,
  public: Boolean(h.public),
  demo: Boolean(h.demo),
  note: h.note || '',
  hasPlan: Boolean(h.layout),
  proposed: Boolean(h.proposedAt),
  capacity: h.layout ? hallCapacity(h.layout) : { seats: 0, standing: h.capacity || 0, total: h.capacity || 0, accessible: 0 },
  createdAt: h.createdAt,
});

/** Sălile vizibile pentru un organizator (biblioteca publică + ale lui) sau pentru platformă (toate). */
export function hallsFor(tenant = null) {
  return store
    .filter('halls', (h) => !h.deleted && (tenant ? h.public || h.owner === tenant : true))
    .sort((a, b) => Number(b.public) - Number(a.public) || a.city.localeCompare(b.city, 'ro') || a.name.localeCompare(b.name, 'ro'));
}
export const findHall = (id, tenant = null) => hallsFor(tenant).find((h) => h.id === id) || null;

export function saveHall({ name, city, address = '', layout = null, capacity = 0, owner, isPublic = false, note = '' }) {
  return store.insert('halls', { id: uid(), name, city, address, layout, capacity: layout ? hallCapacity(layout).total : Math.max(0, Math.floor(capacity)), owner, public: isPublic, note, createdAt: new Date().toISOString() });
}

/** Harta unui eveniment din sală: geometria copiată și blocată + categoriile de preț (implicit una). */
export function mapFromHall(hall, { name, categories, tenant = null, seriesSlug = null } = {}) {
  const cats = (categories?.length ? categories : [{ name: 'Standard', price: 100 }]).slice(0, 12).map((c, i) => ({
    id: c.id || `cat-${i + 1}`,
    name: String(c.name || `Categoria ${i + 1}`).slice(0, 40),
    price: Math.max(0, r2(Number(c.price) || 0)),
    color: c.color || COLORS[i % COLORS.length],
  }));
  const first = cats[0].id;
  const layout = hall.layout;
  return store.insert('seatmaps', {
    id: uid(),
    name: name || hall.name,
    width: layout.width,
    height: layout.height,
    stage: { ...layout.stage },
    categories: cats,
    sections: layout.sections.map((s) => (s.kind === 'standing' ? { ...s, category: cats.at(-1).id } : { ...s, defaultCategory: first, seats: structuredClone(s.seats || {}) })),
    hallId: hall.id,
    locked: true,
    tenant,
    seriesSlug,
    createdAt: new Date().toISOString(),
  });
}

/**
 * Pentru o hartă blocată pe sală: din modificările primite se păstrează doar ce ține de eveniment
 * (categorii, categoria fiecărui loc, locuri blocate pentru invitații / tehnic, capacitatea zonelor în
 * picioare cel mult cât permite sala). Geometria rămâne cea a sălii.
 */
export function overlayOnto(current, next) {
  const catIds = new Set(next.categories.map((c) => c.id));
  const fallback = next.categories[0].id;
  const byId = new Map(next.sections.map((s) => [s.id, s]));
  const sections = current.sections.map((s) => {
    const n = byId.get(s.id) || {};
    if (s.kind === 'standing') {
      const hallCap = s.hallCapacity ?? s.capacity;
      return { ...s, hallCapacity: hallCap, capacity: Math.max(0, Math.min(hallCap, Number(n.capacity ?? s.capacity) || 0)), category: catIds.has(n.category) ? n.category : catIds.has(s.category) ? s.category : fallback };
    }
    const seats = {};
    for (const [k, v] of Object.entries(s.seats || {})) {
      // geometria (culoare, locuri accesibile) vine din sală
      const o = {};
      if (v.off) o.off = true;
      if (v.acc) o.acc = true;
      if (Object.keys(o).length) seats[k] = o;
    }
    for (const [k, v] of Object.entries(n.seats || {})) {
      if (seats[k]?.off) continue;
      const o = { ...(seats[k] || {}) };
      if (v.cat && catIds.has(v.cat)) o.cat = v.cat;
      if (v.blocked) o.blocked = true;
      if (Object.keys(o).length) seats[k] = o;
    }
    return { ...s, defaultCategory: catIds.has(n.defaultCategory) ? n.defaultCategory : catIds.has(s.defaultCategory) ? s.defaultCategory : fallback, seats };
  });
  return { name: next.name, categories: next.categories, sections };
}

// ------------------------------------------------------------------ biblioteca inițială (demo)
function seated(id, name, x, y, rows, perRow, { rotation = 0, rowStart = 'A', aisles = [], accessibleRow = null } = {}) {
  const seats = {};
  for (let r = 0; r < rows; r++) {
    const row = String.fromCharCode(rowStart.charCodeAt(0) + r);
    for (const n of aisles) seats[`${row}${n}`] = { off: true };
  }
  if (accessibleRow) for (const n of [1, 2, perRow - 1, perRow]) seats[`${accessibleRow}${n}`] = { ...(seats[`${accessibleRow}${n}`] || {}), acc: true };
  return { id, name, kind: 'seated', x, y, rotation, rows, seatsPerRow: perRow, rowStart, seats };
}
const standingZone = (id, name, x, y, width, height, capacity) => ({ id, name, kind: 'standing', x, y, rotation: 0, width, height, capacity });

export function seedHalls() {
  if (store.find('halls', (h) => h.seed)) return;
  const now = new Date().toISOString();
  const demoNote = 'Plan demonstrativ, aproximativ: nu e planul oficial al sălii. Verifică numerotarea cu administratorul sălii înainte de vânzare.';
  const list = [
    {
      name: 'Sala Polivalentă Craiova',
      city: 'Craiova',
      address: 'Bd. Știrbei Vodă',
      note: demoNote,
      layout: {
        width: 1420,
        height: 1100,
        stage: { x: 560, y: 40, w: 400, h: 70, label: 'SCENA' },
        sections: [
          standingZone('teren', 'Teren (în picioare)', 540, 170, 440, 380, 1200),
          // secțiunile se rotesc în jurul centrului: 22 locuri × 26 = 572 lățime, 12 rânduri × 28 = 336 înălțime
          seated('tribuna-1', 'Tribuna 1', 46, 192, 12, 22, { rotation: 90, aisles: [11, 12], accessibleRow: 'A' }),
          seated('tribuna-2', 'Tribuna 2', 902, 192, 12, 22, { rotation: -90, aisles: [11, 12], accessibleRow: 'A' }),
          seated('peluza', 'Peluza', 422, 700, 12, 26, { aisles: [9, 18], accessibleRow: 'A' }),
        ],
      },
    },
    {
      name: 'Sala Palatului',
      city: 'București',
      address: 'Str. Ion Câmpineanu 28',
      note: demoNote,
      layout: {
        width: 1200,
        height: 980,
        stage: { x: 350, y: 40, w: 500, h: 70, label: 'SCENA' },
        sections: [
          seated('parter-st', 'Parter stânga', 100, 170, 18, 12, { accessibleRow: 'A' }),
          seated('parter-centru', 'Parter centru', 445, 170, 18, 12),
          seated('parter-dr', 'Parter dreapta', 790, 170, 18, 12, { accessibleRow: 'A' }),
          seated('balcon', 'Balcon', 260, 720, 8, 26, { rowStart: 'A' }),
        ],
      },
    },
    {
      name: 'Șablon: sală de teatru (≈300 locuri)',
      city: 'Oricare',
      note: 'Șablon generic: copiază-l și ajustează-l după sala ta.',
      layout: {
        width: 1000,
        height: 760,
        stage: { x: 300, y: 40, w: 400, h: 60, label: 'SCENA' },
        sections: [seated('parter', 'Parter', 210, 160, 14, 22, { aisles: [11], accessibleRow: 'N' }), seated('loja', 'Lojă', 300, 600, 4, 16)],
      },
    },
    {
      name: 'Șablon: club (în picioare + VIP)',
      city: 'Oricare',
      note: 'Șablon generic pentru concerte în club.',
      layout: {
        width: 1000,
        height: 700,
        stage: { x: 300, y: 40, w: 400, h: 70, label: 'SCENA' },
        sections: [standingZone('ring', 'Ring', 220, 160, 560, 320, 700), standingZone('vip', 'Lojă VIP', 380, 520, 240, 120, 80)],
      },
    },
  ];
  for (const h of list) store.insert('halls', { id: uid(), ...h, capacity: hallCapacity(h.layout).total, owner: 'platform', public: true, demo: true, seed: true, createdAt: now });
  store.touch();
}
