// Geometria hărților de locuri — aceeași ca pe server (server/lib/seatmaps.js), ca editorul și selectorul
// să deseneze exact locurile pe care serverul le vinde.
export const SEAT_GAP = 26;
export const ROW_GAP = 28;
export const SEAT_R = 9;

export const rowLabel = (start, i) => {
  const base = (start || 'A').toUpperCase().charCodeAt(0) - 65;
  const n = base + i;
  return n < 26 ? String.fromCharCode(65 + n) : `${String.fromCharCode(65 + Math.floor(n / 26) - 1)}${String.fromCharCode(65 + (n % 26))}`;
};

export const sectionSize = (s) => (s.kind === 'standing' ? { w: s.width, h: s.height } : { w: s.seatsPerRow * SEAT_GAP, h: s.rows * ROW_GAP });

/** Transformarea SVG a unei secțiuni (poziție + rotație în jurul centrului). */
export const sectionTransform = (s) => {
  const { w, h } = sectionSize(s);
  return `translate(${s.x} ${s.y}) rotate(${s.rotation || 0} ${w / 2} ${h / 2})`;
};

export const seatPos = (r, n) => ({ cx: (n - 1) * SEAT_GAP + SEAT_GAP / 2, cy: r * ROW_GAP + ROW_GAP / 2 });

/** Locurile unei secțiuni așezate (inclusiv cele scoase, marcate `off`, pentru editor). */
export function sectionSeats(s, cats, { includeOff = false } = {}) {
  const out = [];
  if (s.kind !== 'seated') return out;
  for (let r = 0; r < s.rows; r++) {
    const row = rowLabel(s.rowStart, r);
    for (let n = 1; n <= s.seatsPerRow; n++) {
      const key = `${row}${n}`;
      const cfg = s.seats?.[key] || {};
      if (cfg.off && !includeOff) continue;
      const cat = cats.get(cfg.cat || s.defaultCategory);
      out.push({ id: `${s.id}:${key}`, key, row, r, n, ...seatPos(r, n), off: Boolean(cfg.off), acc: Boolean(cfg.acc), blocked: Boolean(cfg.blocked), cat, label: `${s.name} · Rând ${row} · Loc ${n}` });
    }
  }
  return out;
}

export function capacityOf(map) {
  const cats = new Map(map.categories.map((c) => [c.id, c]));
  const by = new Map(map.categories.map((c) => [c.id, { ...c, count: 0 }]));
  let seats = 0;
  let standing = 0;
  let blocked = 0;
  for (const s of map.sections) {
    if (s.kind === 'standing') {
      standing += s.capacity || 0;
      if (by.has(s.category)) by.get(s.category).count += s.capacity || 0;
      continue;
    }
    for (const seat of sectionSeats(s, cats)) {
      if (seat.blocked) {
        blocked++;
        continue;
      }
      seats++;
      if (seat.cat && by.has(seat.cat.id)) by.get(seat.cat.id).count++;
    }
  }
  const byCategory = [...by.values()];
  return { seats, standing, blocked, byCategory, maxRevenue: byCategory.reduce((t, c) => t + c.count * c.price, 0) };
}

/** Transformă coordonatele unui eveniment de pointer în unitățile hărții (viewBox). */
export function svgPoint(svg, e) {
  const pt = svg.createSVGPoint();
  pt.x = e.clientX;
  pt.y = e.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}
