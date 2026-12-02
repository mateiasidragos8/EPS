// Panou → Hărți de locuri: editor vizual. Organizatorul desenează sala (secțiuni cu rânduri, zone în picioare,
// scena), „pictează” categoriile de preț pe locuri, marchează locurile accesibile / blocate / culoarele
// și atribuie harta unui eveniment. Serverul vinde exact locurile desenate aici.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Move, Paintbrush, Eraser, Accessibility, Ban, Plus, Copy, Trash2, Save, Undo2, Armchair, Users, CalendarCheck, FilePlus2, Lock, Unlock, Library } from 'lucide-react';
import { Field } from '../../../components/ui.jsx';
import { moneyRON as money, num } from '../../../lib/format.js';
import { ROW_GAP, SEAT_R, capacityOf, rowLabel, sectionSeats, sectionSize, sectionTransform, svgPoint } from '../../../lib/seatmap.js';

const TOOLS = [
  ['select', 'Mută / selectează', Move],
  ['paint', 'Pictează categoria', Paintbrush],
  ['off', 'Șterge loc (culoar)', Eraser],
  ['acc', 'Loc accesibil', Accessibility],
  ['blocked', 'Blocat (tehnic, invitații)', Ban],
];
const PRESET_COLORS = ['#ff2e88', '#7c5cff', '#22d3ee', '#3df5c2', '#d7ff3a', '#ff6a3d', '#f9a8d4', '#a78bfa'];
const snap = (v) => Math.round(v / 5) * 5;
const newId = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const TEMPLATE = () => ({
  name: 'Hartă nouă',
  width: 1000,
  height: 700,
  stage: { x: 300, y: 40, w: 400, h: 60, label: 'SCENA' },
  categories: [
    { id: 'cat-a', name: 'Categoria A', price: 150, color: '#ff2e88' },
    { id: 'cat-b', name: 'Categoria B', price: 100, color: '#7c5cff' },
  ],
  sections: [{ id: 'parter', name: 'Parter', kind: 'seated', x: 318, y: 180, rotation: 0, rows: 8, seatsPerRow: 14, rowStart: 'A', defaultCategory: 'cat-a', seats: {} }],
});

function cleanSeat(cfg) {
  const o = {};
  if (cfg.cat) o.cat = cfg.cat;
  if (cfg.off) o.off = true;
  if (cfg.acc) o.acc = true;
  if (cfg.blocked) o.blocked = true;
  return Object.keys(o).length ? o : null;
}

function Canvas({ map, sel, setSel, tool, paintCat, onBegin, onChange, locked }) {
  const svgRef = useRef(null);
  const drag = useRef(null);
  const paint = useRef(null);
  const cats = useMemo(() => new Map(map.categories.map((c) => [c.id, c])), [map.categories]);

  const applySeat = useCallback(
    (m, sectionId, key, value) => {
      const s = m.sections.find((x) => x.id === sectionId);
      if (!s) return;
      const cfg = { ...(s.seats[key] || {}) };
      if (tool === 'paint') {
        cfg.cat = paintCat === s.defaultCategory ? undefined : paintCat;
        cfg.off = false;
      } else cfg[tool] = value;
      const c = cleanSeat(cfg);
      if (c) s.seats[key] = c;
      else delete s.seats[key];
    },
    [tool, paintCat]
  );

  const startDrag = (e, kind, id) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    setSel(id);
    if (locked) return; // sala din bibliotecă: secțiunile nu se mută
    const p = svgPoint(svgRef.current, e);
    const target = kind === 'stage' ? map.stage : map.sections.find((s) => s.id === id);
    drag.current = { kind, id, p0: p, x0: target.x, y0: target.y, moved: false };
    svgRef.current.setPointerCapture(e.pointerId);
  };

  const startPaint = (e, s, seats) => {
    if (tool === 'select') return;
    e.stopPropagation();
    setSel(s.id);
    const first = seats[0];
    const cur = s.seats[first.key] || {};
    const value = tool === 'paint' ? true : !cur[tool];
    paint.current = { value, done: new Set(seats.map((x) => `${s.id}|${x.key}`)) };
    onBegin();
    onChange((m) => seats.forEach((x) => applySeat(m, s.id, x.key, value)), { record: false });
    svgRef.current.setPointerCapture(e.pointerId);
  };

  const onMove = (e) => {
    if (drag.current) {
      const d = drag.current;
      const p = svgPoint(svgRef.current, e);
      const x = snap(Math.max(0, Math.min(map.width - 20, d.x0 + p.x - d.p0.x)));
      const y = snap(Math.max(0, Math.min(map.height - 20, d.y0 + p.y - d.p0.y)));
      if (!d.moved) {
        d.moved = true;
        onBegin();
      }
      onChange(
        (m) => {
          const t = d.kind === 'stage' ? m.stage : m.sections.find((s) => s.id === d.id);
          t.x = x;
          t.y = y;
        },
        { record: false }
      );
    } else if (paint.current) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const k = el?.getAttribute?.('data-seat');
      if (!k || paint.current.done.has(k)) return;
      paint.current.done.add(k);
      const [sid, key] = k.split('|');
      onChange((m) => applySeat(m, sid, key, paint.current.value), { record: false });
    }
  };
  const end = () => {
    drag.current = null;
    paint.current = null;
  };

  return (
    <svg
      ref={svgRef}
      className={`sm-canvas tool-${tool}`}
      viewBox={`0 0 ${map.width} ${map.height}`}
      onPointerMove={onMove}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerDown={() => setSel(null)}
      role="application"
      aria-label="Editor hartă de locuri"
    >
      <defs>
        <pattern id="sm-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0H0V20" className="sm-gridline" />
        </pattern>
      </defs>
      <rect width={map.width} height={map.height} fill="url(#sm-grid)" className="sm-board" />

      <g transform={`translate(${map.stage.x} ${map.stage.y})`} className={`sm-stage ${sel === 'stage' ? 'is-sel' : ''}`} onPointerDown={(e) => startDrag(e, 'stage', 'stage')}>
        <rect width={map.stage.w} height={map.stage.h} rx="10" />
        <text x={map.stage.w / 2} y={map.stage.h / 2 + 5} textAnchor="middle">
          {map.stage.label}
        </text>
      </g>

      {map.sections.map((s) => {
        const { w, h } = sectionSize(s);
        if (s.kind === 'standing') {
          const c = cats.get(s.category);
          return (
            <g key={s.id} transform={sectionTransform(s)} className={`sm-section sm-zone ${sel === s.id ? 'is-sel' : ''}`} onPointerDown={(e) => startDrag(e, 'section', s.id)}>
              <rect width={w} height={h} rx="12" style={{ fill: c?.color, stroke: c?.color }} className="sm-zone-fill" />
              <text x={w / 2} y={h / 2 - 4} textAnchor="middle" className="sm-zone-name">
                {s.name}
              </text>
              <text x={w / 2} y={h / 2 + 14} textAnchor="middle" className="sm-zone-cap">
                {num(s.capacity)} în picioare · {c ? money(c.price) : ''}
              </text>
            </g>
          );
        }
        const seats = sectionSeats(s, cats, { includeOff: true });
        const rows = Array.from({ length: s.rows }, (_, r) => rowLabel(s.rowStart, r));
        return (
          <g key={s.id} transform={sectionTransform(s)} className={`sm-section ${sel === s.id ? 'is-sel' : ''}`}>
            <rect x={-28} y={-30} width={w + 36} height={h + 38} rx="10" className="sm-section-bg" onPointerDown={(e) => startDrag(e, 'section', s.id)} />
            <text x={w / 2} y={-12} textAnchor="middle" className="sm-section-name" onPointerDown={(e) => startDrag(e, 'section', s.id)}>
              {s.name}
            </text>
            {rows.map((row, r) => (
              <text
                key={row}
                x={-14}
                y={r * ROW_GAP + ROW_GAP / 2 + 4}
                textAnchor="middle"
                className="sm-row-label"
                onPointerDown={(e) => (tool === 'select' ? startDrag(e, 'section', s.id) : startPaint(e, s, seats.filter((x) => x.r === r)))}
              >
                <title>{tool === 'select' ? `Rândul ${row}` : `Aplică pe tot rândul ${row}`}</title>
                {row}
              </text>
            ))}
            {seats.map((seat) => {
              const color = seat.cat?.color || '#888';
              const common = {
                'data-seat': `${s.id}|${seat.key}`,
                onPointerDown: (e) => (tool === 'select' ? startDrag(e, 'section', s.id) : startPaint(e, s, [seat])),
                className: `sm-seat ${seat.off ? 'is-off' : ''} ${seat.blocked ? 'is-blocked' : ''}`,
                style: seat.off ? undefined : { fill: color },
              };
              return (
                <g key={seat.key}>
                  {seat.acc && !seat.off ? (
                    <rect x={seat.cx - SEAT_R} y={seat.cy - SEAT_R} width={SEAT_R * 2} height={SEAT_R * 2} rx="3" {...common} />
                  ) : (
                    <circle cx={seat.cx} cy={seat.cy} r={seat.off ? SEAT_R - 3 : SEAT_R} {...common} />
                  )}
                  {seat.blocked && !seat.off && <path d={`M${seat.cx - 4},${seat.cy - 4}L${seat.cx + 4},${seat.cy + 4}M${seat.cx + 4},${seat.cy - 4}L${seat.cx - 4},${seat.cy + 4}`} className="sm-x" />}
                  <title>
                    {seat.label}
                    {seat.off ? ' — scos (culoar)' : ` — ${seat.cat?.name || ''}${seat.acc ? ' · accesibil' : ''}${seat.blocked ? ' · blocat' : ''}`}
                  </title>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

function SectionProps({ s, map, onChange, onDelete, onDuplicate, locked }) {
  const set = (patch) => onChange((m) => Object.assign(m.sections.find((x) => x.id === s.id), patch));
  const n = (v) => (v === '' ? 0 : Number(v));
  return (
    <div className="sm-props">
      <div className="row-between">
        <h4 className="h5 with-icon">{s.kind === 'standing' ? <Users size={16} /> : <Armchair size={16} />} {locked ? s.name : 'Secțiune'}</h4>
        {!locked && (
        <span className="row-actions">
          <button type="button" className="icon-btn icon-btn-sm" onClick={onDuplicate} aria-label="Duplică secțiunea" title="Duplică">
            <Copy size={15} />
          </button>
          <button type="button" className="icon-btn icon-btn-sm" onClick={onDelete} aria-label="Șterge secțiunea" title="Șterge" disabled={map.sections.length < 2}>
            <Trash2 size={15} />
          </button>
        </span>
        )}
      </div>
      {locked ? (
        <div className="form-grid sm-grid3">
          {s.kind === 'seated' ? (
            <Field label="Categoria implicită" className="span-3" hint={`${s.rows} rânduri × ${s.seatsPerRow} locuri, din planul sălii`}>
              <select value={s.defaultCategory} onChange={(e) => set({ defaultCategory: e.target.value })}>
                {map.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {money(c.price)}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <>
              <Field label="Capacitate" hint={`Cel mult ${num(s.hallCapacity ?? s.capacity)} (sala)`}>
                <input type="number" min="0" value={s.capacity} onChange={(e) => set({ capacity: Math.max(0, Math.min(s.hallCapacity ?? Infinity, n(e.target.value))) })} />
              </Field>
              <Field label="Categoria de preț" className="span-2">
                <select value={s.category} onChange={(e) => set({ category: e.target.value })}>
                  {map.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {money(c.price)}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
      ) : (
      <>
      <Field label="Nume">
        <input value={s.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      {s.kind === 'seated' ? (
        <div className="form-grid sm-grid3">
          <Field label="Rânduri">
            <input type="number" min="1" max="60" value={s.rows} onChange={(e) => set({ rows: Math.max(1, Math.min(60, n(e.target.value))) })} />
          </Field>
          <Field label="Locuri / rând">
            <input type="number" min="1" max="80" value={s.seatsPerRow} onChange={(e) => set({ seatsPerRow: Math.max(1, Math.min(80, n(e.target.value))) })} />
          </Field>
          <Field label="Primul rând">
            <input value={s.rowStart} maxLength={1} onChange={(e) => /^[A-Za-z]?$/.test(e.target.value) && set({ rowStart: e.target.value.toUpperCase() || 'A' })} />
          </Field>
          <Field label="Categoria implicită" className="span-3">
            <select value={s.defaultCategory} onChange={(e) => set({ defaultCategory: e.target.value })}>
              {map.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {money(c.price)}
                </option>
              ))}
            </select>
          </Field>
        </div>
      ) : (
        <div className="form-grid sm-grid3">
          <Field label="Capacitate">
            <input type="number" min="0" value={s.capacity} onChange={(e) => set({ capacity: Math.max(0, n(e.target.value)) })} />
          </Field>
          <Field label="Lățime">
            <input type="number" min="40" value={s.width} onChange={(e) => set({ width: Math.max(40, n(e.target.value)) })} />
          </Field>
          <Field label="Înălțime">
            <input type="number" min="40" value={s.height} onChange={(e) => set({ height: Math.max(40, n(e.target.value)) })} />
          </Field>
          <Field label="Categoria de preț" className="span-3">
            <select value={s.category} onChange={(e) => set({ category: e.target.value })}>
              {map.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {money(c.price)}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <Field label={`Rotație · ${s.rotation || 0}°`}>
        <input type="range" min="-90" max="90" step="5" value={s.rotation || 0} onChange={(e) => set({ rotation: Number(e.target.value) })} className="range" />
      </Field>
      </>
      )}
      {s.kind === 'seated' && <p className="dim small">Unelte: alege „Pictează” și trage peste locuri. Click pe litera rândului aplică unealta pe tot rândul.</p>}
    </div>
  );
}

function StageProps({ map, onChange }) {
  const set = (patch) => onChange((m) => Object.assign(m.stage, patch));
  return (
    <div className="sm-props">
      <h4 className="h5">Scena</h4>
      <div className="form-grid sm-grid3">
        <Field label="Text">
          <input value={map.stage.label} onChange={(e) => set({ label: e.target.value })} />
        </Field>
        <Field label="Lățime">
          <input type="number" min="40" value={map.stage.w} onChange={(e) => set({ w: Math.max(40, Number(e.target.value) || 40) })} />
        </Field>
        <Field label="Înălțime">
          <input type="number" min="20" value={map.stage.h} onChange={(e) => set({ h: Math.max(20, Number(e.target.value) || 20) })} />
        </Field>
      </div>
    </div>
  );
}

export default function SeatmapEditor({ call, initialId = null }) {
  const [list, setList] = useState(null);
  const [id, setId] = useState(null);
  const [map, setMap] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState(null);
  const [tool, setTool] = useState('select');
  const [paintCat, setPaintCat] = useState(null);
  const [msg, setMsg] = useState(null);
  const [assignTo, setAssignTo] = useState('');
  const [unlock, setUnlock] = useState(false);
  const [hallForm, setHallForm] = useState(null);
  const history = useRef([]);

  const loadList = useCallback(() => call('/admin/seatmaps').then((x) => {
    setList(x);
    return x;
  }), [call]);

  const open = useCallback(
    async (mapId) => {
      const m = await call(`/admin/seatmaps/${mapId}`);
      const { capacity, ...rest } = m; // eslint-disable-line no-unused-vars
      setId(mapId);
      setMap(rest);
      setPaintCat(rest.categories[0]?.id);
      setSel(null);
      setDirty(false);
      setUnlock(false);
      setHallForm(null);
      history.current = [];
    },
    [call]
  );

  useEffect(() => {
    loadList()
      .then((x) => {
        const first = x.maps.find((m) => m.id === initialId) || x.maps[0];
        if (first) open(first.id);
      })
      .catch((e) => setMsg(e.message));
  }, [loadList, open, initialId]);

  // avertizare la închiderea paginii cu modificări nesalvate
  useEffect(() => {
    if (!dirty) return undefined;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  // starea curentă ținută și într-un ref: mai multe evenimente de pointer pot veni înainte de randare
  const mapRef = useRef(null);
  mapRef.current = map;
  const begin = useCallback(() => {
    if (mapRef.current) history.current = [...history.current.slice(-49), structuredClone(mapRef.current)];
  }, []);
  const change = useCallback(
    (fn, { record = true } = {}) => {
      if (!mapRef.current) return;
      if (record) begin();
      const next = structuredClone(mapRef.current);
      fn(next);
      mapRef.current = next;
      setMap(next);
      setDirty(true);
    },
    [begin]
  );
  const undo = () => {
    const prev = history.current.pop();
    if (prev) {
      mapRef.current = prev;
      setMap(prev);
      setDirty(true);
    }
  };

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const cap = useMemo(() => (map ? capacityOf(map) : null), [map]);

  if (!list || !map) return msg ? <p className="form-error">{msg}</p> : null;

  const selected = map.sections.find((s) => s.id === sel);
  const confirmLeave = () => !dirty || window.confirm('Ai modificări nesalvate. Le pierzi?');

  const save = async () => {
    setMsg(null);
    try {
      const r = await call(`/admin/seatmaps/${id}`, { method: 'PUT', body: unlock ? { ...map, unlock: true } : map });
      setDirty(false);
      setUnlock(false);
      const { capacity, ...rest } = r; // eslint-disable-line no-unused-vars
      setMap(rest);
      setMsg(`Salvat · ${num(r.capacity.seats + r.capacity.standing)} locuri.`);
      loadList();
    } catch (e) {
      setMsg(e.message);
    }
  };
  const create = async (body) => {
    if (!confirmLeave()) return;
    try {
      const r = await call('/admin/seatmaps', { method: 'POST', body });
      await loadList();
      await open(r.id);
      setMsg('Hartă creată.');
    } catch (e) {
      setMsg(e.message);
    }
  };
  const fromHall = async (hallId) => {
    const h = list.halls?.find((x) => x.id === hallId);
    if (h) await create({ fromHall: hallId, name: h.name });
  };
  const saveAsHall = async (e) => {
    e.preventDefault();
    try {
      const h = await call(`/admin/seatmaps/${id}/hall`, { method: 'POST', body: hallForm });
      setHallForm(null);
      setMsg(`Sala „${h.name}” e salvată ${h.public ? 'în biblioteca publică' : 'în sălile tale'}: o poți folosi la alte evenimente și turnee.`);
      loadList();
    } catch (x) {
      setMsg(x.message);
    }
  };
  const locked = Boolean(map.locked) && !unlock;
  const tools = locked ? TOOLS.filter(([v]) => ['select', 'paint', 'blocked'].includes(v)) : TOOLS;
  const assign = async () => {
    if (!assignTo) return;
    if (dirty) await save();
    try {
      await call(`/admin/seatmaps/${id}/event`, { method: 'PUT', body: { eventSlug: assignTo } });
      setMsg(`Harta e folosită acum la ${list.events.find((e) => e.slug === assignTo)?.title}. Cumpărătorii aleg locul pe hartă.`);
      loadList();
    } catch (e) {
      setMsg(e.message);
    }
  };
  // secțiunea nouă se așază sub tot ce e deja desenat (planșa crește dacă nu mai e loc)
  const addSection = (kind) =>
    change((m) => {
      const sid = newId(kind === 'standing' ? 'zona' : 'sec');
      const sec =
        kind === 'standing'
          ? { id: sid, kind, rotation: 0, name: `Zonă ${m.sections.length + 1}`, width: 300, height: 140, capacity: 300, category: m.categories.at(-1).id }
          : { id: sid, kind, rotation: 0, name: `Secțiunea ${m.sections.length + 1}`, rows: 5, seatsPerRow: 10, rowStart: 'A', defaultCategory: m.categories[0].id, seats: {} };
      const { w, h } = sectionSize(sec);
      const bottom = Math.max(m.stage.y + m.stage.h, ...m.sections.map((s) => s.y + sectionSize(s).h));
      sec.x = snap(Math.max(30, m.width / 2 - w / 2));
      sec.y = snap(bottom + 50);
      if (sec.y + h + 30 > m.height) m.height = Math.min(4000, snap(sec.y + h + 40));
      m.sections.push(sec);
      setSel(sid);
      setTool('select');
    });
  const addCategory = () =>
    change((m) => {
      const used = new Set(m.categories.map((c) => c.color));
      m.categories.push({ id: newId('cat'), name: `Categoria ${String.fromCharCode(65 + m.categories.length)}`, price: 50, color: PRESET_COLORS.find((c) => !used.has(c)) || '#7c5cff' });
    });
  const removeCategory = (cid) =>
    change((m) => {
      const fallback = m.categories.find((c) => c.id !== cid).id;
      m.categories = m.categories.filter((c) => c.id !== cid);
      for (const s of m.sections) {
        if (s.defaultCategory === cid) s.defaultCategory = fallback;
        if (s.category === cid) s.category = fallback;
        for (const [k, v] of Object.entries(s.seats || {})) if (v.cat === cid) s.seats[k] = { ...v, cat: undefined };
      }
      if (paintCat === cid) setPaintCat(fallback);
    });
  const usedBy = list.maps.find((m) => m.id === id)?.events || [];

  return (
    <div className="sm-editor">
      <div className="sm-topbar">
        <select
          value={id}
          onChange={(e) => {
            if (confirmLeave()) open(e.target.value);
          }}
          aria-label="Harta"
        >
          {list.maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {num(m.capacity.seats + m.capacity.standing)} locuri{m.locked ? ' · plan de sală' : ''}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => create(TEMPLATE())}>
          <FilePlus2 size={15} /> Hartă nouă
        </button>
        {list.halls?.length > 0 && (
          <select value="" onChange={(e) => e.target.value && confirmLeave() && fromHall(e.target.value)} aria-label="Hartă dintr-o sală" className="sm-hall-pick">
            <option value="">Din biblioteca de săli…</option>
            {list.halls.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} · {h.city} · {num(h.capacity.total)} locuri{h.public ? '' : ' (sala ta)'}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => create({ ...map, name: `${map.name} (copie)` })}>
          <Copy size={15} /> Duplică
        </button>
        <span className="sm-spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={undo} disabled={!history.current.length} title="Ctrl+Z">
          <Undo2 size={15} /> Anulează
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={!dirty}>
          <Save size={15} /> {dirty ? 'Salvează' : 'Salvat'}
        </button>
      </div>

      {locked && (
        <div className="sm-locked">
          <Lock size={16} />
          <span>
            Sala <b>{map.hallName || 'din bibliotecă'}</b>: planul (secțiuni, rânduri, culoare, locuri accesibile) e fix. Pictează categoriile de preț peste locuri, setează prețurile și blochează locurile pentru invitații.
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.confirm('Deblochezi planul? Harta devine o copie independentă de sală, pe care o poți modifica liber.') && (setUnlock(true), setDirty(true))}>
            <Unlock size={14} /> Modifică planul
          </button>
        </div>
      )}
      <div className="sm-toolbar" role="toolbar" aria-label="Unelte">
        {tools.map(([v, l, I]) => (
          <button key={v} type="button" className={`sm-tool ${tool === v ? 'is-active' : ''}`} onClick={() => setTool(v)} aria-pressed={tool === v} title={l}>
            <I size={16} /> <span>{l}</span>
          </button>
        ))}
        {tool === 'paint' && (
          <span className="sm-paint-cats">
            {map.categories.map((c) => (
              <button key={c.id} type="button" className={`sm-swatch ${paintCat === c.id ? 'is-active' : ''}`} onClick={() => setPaintCat(c.id)} title={`${c.name} · ${money(c.price)}`} aria-pressed={paintCat === c.id}>
                <i style={{ background: c.color }} /> {c.name}
              </button>
            ))}
          </span>
        )}
      </div>

      <div className="sm-layout">
        <div className="sm-stagebox">
          <Canvas map={map} sel={sel} setSel={setSel} tool={tool} paintCat={paintCat} onBegin={begin} onChange={change} locked={locked} />
          {!locked && (
          <div className="sm-add">
            <button type="button" className="btn btn-glass btn-sm" onClick={() => addSection('seated')}>
              <Plus size={14} /> Secțiune cu locuri
            </button>
            <button type="button" className="btn btn-glass btn-sm" onClick={() => addSection('standing')}>
              <Plus size={14} /> Zonă în picioare
            </button>
          </div>
          )}
        </div>

        <aside className="sm-side">
          {selected ? (
            <SectionProps
              s={selected}
              map={map}
              locked={locked}
              onChange={change}
              onDelete={() => {
                change((m) => {
                  m.sections = m.sections.filter((x) => x.id !== selected.id);
                });
                setSel(null);
              }}
              onDuplicate={() =>
                change((m) => {
                  const copy = { ...structuredClone(selected), id: newId('sec'), name: `${selected.name} (2)`, x: Math.min(m.width - 40, selected.x + 40), y: Math.min(m.height - 40, selected.y + 40) };
                  m.sections.push(copy);
                  setSel(copy.id);
                })
              }
            />
          ) : sel === 'stage' && !locked ? (
            <StageProps map={map} onChange={change} />
          ) : (
            <div className="sm-props">
              <h4 className="h5">Harta</h4>
              <Field label="Nume">
                <input value={map.name} onChange={(e) => change((m) => (m.name = e.target.value))} />
              </Field>
              {!locked && (
              <div className="form-grid">
                <Field label="Lățime planșă">
                  <input type="number" min="400" max="4000" value={map.width} onChange={(e) => change((m) => (m.width = Math.max(400, Number(e.target.value) || 400)))} />
                </Field>
                <Field label="Înălțime planșă">
                  <input type="number" min="300" max="4000" value={map.height} onChange={(e) => change((m) => (m.height = Math.max(300, Number(e.target.value) || 300)))} />
                </Field>
              </div>
              )}
              <p className="dim small">{locked ? 'Click pe o secțiune ca să-i alegi categoria implicită; cu „Pictează” trage peste locuri.' : 'Click pe o secțiune sau pe scenă ca să le editezi. Trage ca să le muți.'}</p>
              {!map.locked &&
                (hallForm ? (
                  <form className="sm-hall-form" onSubmit={saveAsHall}>
                    <Field label="Numele sălii">
                      <input value={hallForm.name} onChange={(e) => setHallForm((f) => ({ ...f, name: e.target.value }))} />
                    </Field>
                    <Field label="Orașul">
                      <input value={hallForm.city} onChange={(e) => setHallForm((f) => ({ ...f, city: e.target.value }))} required />
                    </Field>
                    <span className="row-actions">
                      <button className="btn btn-glass btn-sm">Salvează sala</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHallForm(null)}>
                        Renunță
                      </button>
                    </span>
                  </form>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHallForm({ name: map.name, city: '' })}>
                    <Library size={14} /> Salvează ca sală (pentru alte evenimente)
                  </button>
                ))}
            </div>
          )}

          <div className="sm-props">
            <div className="row-between">
              <h4 className="h5">Categorii de preț</h4>
              <button type="button" className="linklike with-icon small" onClick={addCategory} disabled={map.categories.length >= 12}>
                <Plus size={13} /> Adaugă
              </button>
            </div>
            <ul className="sm-cats">
              <li className="sm-cats-head dim small" aria-hidden="true">
                <span />
                <span>Nume</span>
                <span>Preț (RON)</span>
                <span className="sm-count">Locuri</span>
                <span />
              </li>
              {map.categories.map((c, i) => {
                const count = cap.byCategory.find((x) => x.id === c.id)?.count || 0;
                const upd = (patch) => change((m) => Object.assign(m.categories[i], patch));
                return (
                  <li key={c.id}>
                    <input type="color" value={c.color} onChange={(e) => upd({ color: e.target.value })} aria-label={`Culoare ${c.name}`} />
                    <input value={c.name} onChange={(e) => upd({ name: e.target.value })} aria-label="Nume categorie" />
                    <input type="number" min="0" value={c.price} onChange={(e) => upd({ price: Math.max(0, Number(e.target.value) || 0) })} aria-label={`Preț ${c.name} (RON)`} />
                    <span className="dim small sm-count" title={`${count} locuri în categoria ${c.name}`}>
                      {num(count)}
                    </span>
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => removeCategory(c.id)} disabled={map.categories.length < 2} aria-label={`Șterge ${c.name}`}>
                      <Trash2 size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="sm-props sm-summary">
            <h4 className="h5">Capacitate</h4>
            <dl className="forecast-facts">
              <div>
                <dt className="dim small">Locuri numerotate</dt>
                <dd>{num(cap.seats)}</dd>
              </div>
              <div>
                <dt className="dim small">În picioare</dt>
                <dd>{num(cap.standing)}</dd>
              </div>
              <div>
                <dt className="dim small">Blocate</dt>
                <dd>{num(cap.blocked)}</dd>
              </div>
              <div>
                <dt className="dim small">Încasări maxime</dt>
                <dd>{money(cap.maxRevenue)}</dd>
              </div>
            </dl>
          </div>

          <div className="sm-props">
            <h4 className="h5 with-icon">
              <CalendarCheck size={16} /> Folosește la eveniment
            </h4>
            {usedBy.length > 0 && <p className="dim small">Acum la: {usedBy.map((s) => list.events.find((e) => e.slug === s)?.title || s).join(', ')}</p>}
            <div className="input-group">
              <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} aria-label="Eveniment">
                <option value="">Alege evenimentul…</option>
                {list.events.map((e) => (
                  <option key={e.slug} value={e.slug}>
                    {e.title}
                    {e.seatmapId ? (e.seatmapId === id ? ' (harta asta)' : ' (altă hartă)') : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-glass btn-sm" onClick={assign} disabled={!assignTo}>
                Atribuie
              </button>
            </div>
          </div>
          {msg && <p className="dim small">{msg}</p>}
        </aside>
      </div>
    </div>
  );
}
