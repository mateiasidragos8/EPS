// Hărți de locuri create de organizator în editor.
//
// Model:
//   categories: [{ id, name, price, color }]          — categoriile de preț („pictate” pe locuri)
//   sections:   [{ id, name, kind: 'seated'|'standing', x, y, rotation,
//                  rows, seatsPerRow, rowStart, defaultCategory,
//                  seats: { 'A5': { cat?, off?, acc?, blocked? } },   — excepții pe loc
//                  width, height, capacity, category }]                — doar pentru zonele în picioare
//   stage:      { x, y, w, h, label }
//
// Vânzare: seatSales { eventSlug, seatId, qty?, orderId, status: 'held'|'sold', holdUntil }.
// Locurile din zone în picioare au seatId `${sectionId}:GA` și o cantitate.
import { store } from './store.js';
import { uid } from './http.js';

export const SEAT_GAP = 26; // distanța dintre locuri în unități de hartă
export const ROW_GAP = 28;

export const rowLabel = (start, i) => {
  const base = (start || 'A').toUpperCase().charCodeAt(0) - 65;
  const n = base + i;
  return n < 26 ? String.fromCharCode(65 + n) : `${String.fromCharCode(65 + Math.floor(n / 26) - 1)}${String.fromCharCode(65 + (n % 26))}`;
};

/** Toate locurile numerotate ale hărții, cu preț și stare de configurare. */
export function expandSeats(map) {
  const cats = new Map(map.categories.map((c) => [c.id, c]));
  const out = [];
  for (const s of map.sections) {
    if (s.kind !== 'seated') continue;
    for (let r = 0; r < s.rows; r++) {
      const row = rowLabel(s.rowStart, r);
      for (let n = 1; n <= s.seatsPerRow; n++) {
        const key = `${row}${n}`;
        const cfg = s.seats?.[key] || {};
        if (cfg.off) continue;
        const cat = cats.get(cfg.cat || s.defaultCategory) || map.categories[0];
        out.push({
          id: `${s.id}:${key}`,
          sectionId: s.id,
          section: s.name,
          row,
          rowIndex: r,
          n,
          label: `${s.name} · Rând ${row} · Loc ${n}`,
          categoryId: cat?.id,
          price: cat?.price ?? 0,
          accessible: Boolean(cfg.acc),
          blocked: Boolean(cfg.blocked),
        });
      }
    }
  }
  return out;
}

export function capacityOf(map) {
  const seats = expandSeats(map).filter((s) => !s.blocked);
  const zones = map.sections.filter((s) => s.kind === 'standing');
  const byCat = {};
  for (const s of seats) byCat[s.categoryId] = (byCat[s.categoryId] || 0) + 1;
  for (const z of zones) byCat[z.category] = (byCat[z.category] || 0) + (z.capacity || 0);
  const cats = new Map(map.categories.map((c) => [c.id, c]));
  return {
    seats: seats.length,
    standing: zones.reduce((s, z) => s + (z.capacity || 0), 0),
    blocked: expandSeats(map).filter((s) => s.blocked).length,
    byCategory: Object.entries(byCat).map(([id, count]) => ({ id, name: cats.get(id)?.name || id, count, revenue: count * (cats.get(id)?.price || 0) })),
    maxRevenue: Object.entries(byCat).reduce((s, [id, count]) => s + count * (cats.get(id)?.price || 0), 0),
  };
}

export function eventSeatmap(eventSlug) {
  const link = store.find('eventSeatmaps', (x) => x.eventSlug === eventSlug);
  return link ? store.find('seatmaps', (m) => m.id === link.seatmapId) || null : null;
}

const activeSale = (s, now) => s.status === 'sold' || (s.status === 'held' && new Date(s.holdUntil).getTime() > now);

/** Starea locurilor pentru un eveniment: vândute / rezervate temporar și disponibilitatea zonelor în picioare. */
export function seatStatus(eventSlug, map, now = Date.now()) {
  const sales = store.filter('seatSales', (s) => s.eventSlug === eventSlug && activeSale(s, now));
  const taken = new Map();
  const gaUsed = {};
  for (const s of sales) {
    if (s.seatId.endsWith(':GA')) gaUsed[s.seatId.slice(0, -3)] = (gaUsed[s.seatId.slice(0, -3)] || 0) + (s.qty || 1);
    else taken.set(s.seatId, s.status);
  }
  const zones = {};
  for (const z of map.sections.filter((x) => x.kind === 'standing')) zones[z.id] = Math.max(0, (z.capacity || 0) - (gaUsed[z.id] || 0));
  return { taken, zones };
}

export function commitSeats(order) {
  const rows = store.filter('seatSales', (s) => s.orderId === order.id && s.status === 'held');
  for (const r of rows) {
    r.status = 'sold';
    r.holdUntil = null;
  }
  if (rows.length) store.touch();
}

export function releaseSeats(order) {
  store.remove('seatSales', (s) => s.orderId === order.id && s.status === 'held');
}

export function holdSeats(eventSlug, holds, orderId, holdUntil) {
  for (const h of holds) store.insert('seatSales', { id: uid(), eventSlug, seatId: h.seatId, qty: h.qty || 1, orderId, status: 'held', holdUntil });
}

/**
 * Cele mai bune N locuri alăturate (același rând, aceeași secțiune), sub un preț maxim opțional,
 * preferând rândurile din față și centrul secțiunii.
 */
export function bestSeats(eventSlug, map, count, { maxPrice = Infinity, accessible = false } = {}) {
  const { taken } = seatStatus(eventSlug, map);
  const free = expandSeats(map).filter((s) => !s.blocked && !taken.has(s.id) && s.price <= maxPrice);
  const groups = new Map();
  for (const s of free) {
    const k = `${s.sectionId}|${s.row}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  let best = null;
  for (const seats of groups.values()) {
    seats.sort((a, b) => a.n - b.n);
    const section = map.sections.find((x) => x.id === seats[0].sectionId);
    for (let i = 0; i + count <= seats.length; i++) {
      const block = seats.slice(i, i + count);
      if (block.at(-1).n - block[0].n !== count - 1) continue; // trebuie să fie consecutive (fără culoar)
      if (accessible && !block.some((s) => s.accessible)) continue;
      const center = (section.seatsPerRow + 1) / 2;
      const mid = (block[0].n + block.at(-1).n) / 2;
      const score = -block[0].rowIndex * 3 - Math.abs(mid - center) - block.reduce((t, s) => t + s.price, 0) / 1000;
      if (!best || score > best.score) best = { score, seats: block };
    }
  }
  return best ? best.seats : [];
}

/** Harta implicită pentru The Fool (aceeași configurație ca în versiunea anterioară, acum editabilă). */
export function seedDefaultSeatmap(eventSlug) {
  if (store.find('eventSeatmaps', (x) => x.eventSlug === eventSlug)) return;
  const seats = {};
  const tier = (r) => (r <= 1 ? 'premium' : r <= 4 ? 'standard' : 'economy');
  for (let r = 0; r < 8; r++) {
    const row = rowLabel('A', r);
    for (let n = 1; n <= 14; n++) {
      const center = n >= 5 && n <= 10;
      seats[`${row}${n}`] = { cat: `${tier(r)}${center ? '-centru' : ''}` };
      if ((row === 'H' && (n <= 2 || n >= 13)) || (row === 'D' && (n === 1 || n === 14))) seats[`${row}${n}`].acc = true;
    }
  }
  const map = store.insert('seatmaps', {
    id: uid(),
    name: 'The Fool — sala mare',
    width: 1000,
    height: 640,
    stage: { x: 300, y: 40, w: 400, h: 60, label: 'SCENA' },
    categories: [
      { id: 'premium-centru', name: 'Premium centru', price: 149, color: '#ff2e88' },
      { id: 'premium', name: 'Premium', price: 129, color: '#ff6a3d' },
      { id: 'standard-centru', name: 'Standard centru', price: 109, color: '#7c5cff' },
      { id: 'standard', name: 'Standard', price: 89, color: '#22d3ee' },
      { id: 'economy-centru', name: 'Economy centru', price: 79, color: '#3df5c2' },
      { id: 'economy', name: 'Economy', price: 59, color: '#d7ff3a' },
    ],
    sections: [{ id: 'sala', name: 'Sala', kind: 'seated', x: 330, y: 150, rotation: 0, rows: 8, seatsPerRow: 14, rowStart: 'A', defaultCategory: 'economy', seats }],
    createdAt: new Date().toISOString(),
  });
  store.insert('eventSeatmaps', { eventSlug, seatmapId: map.id });
  // ~30% din locuri vândute deja (demo), mai puțin cele accesibile
  for (const s of expandSeats(map)) {
    if (!s.accessible && (s.rowIndex * 7 + s.n * 13) % 10 < 3) store.insert('seatSales', { id: uid(), eventSlug, seatId: s.id, qty: 1, orderId: 'demo', status: 'sold', holdUntil: null });
  }
}
