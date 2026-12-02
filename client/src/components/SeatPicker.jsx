// Alegerea locului pe harta desenată de organizator: categorii de preț, locuri ocupate în timp real,
// „cele mai bune N locuri alăturate” în bugetul ales și zone în picioare.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, X, ArrowRight, Accessibility } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useCart } from '../context/CartContext.jsx';
import { Stepper, Check } from './ui.jsx';
import { money, plural } from '../lib/format.js';
import { SEAT_R, sectionSeats, sectionSize, sectionTransform, rowLabel, ROW_GAP } from '../lib/seatmap.js';
import { t } from '../lib/i18n.js';

const MAX = 10;

/** Cadrul hărții: doar zona desenată (scenă + secțiuni, cu rotație), ca locurile să fie cât mai mari. */
function bounds(map) {
  const pts = [
    [map.stage.x, map.stage.y],
    [map.stage.x + map.stage.w, map.stage.y + map.stage.h],
  ];
  for (const s of map.sections) {
    const { w, h } = sectionSize(s);
    const a = ((s.rotation || 0) * Math.PI) / 180;
    for (const [px, py] of [
      [-30, -32],
      [w + 8, -32],
      [-30, h + 8],
      [w + 8, h + 8],
    ]) {
      const dx = px - w / 2;
      const dy = py - h / 2;
      pts.push([s.x + w / 2 + dx * Math.cos(a) - dy * Math.sin(a), s.y + h / 2 + dx * Math.sin(a) + dy * Math.cos(a)]);
    }
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const pad = 16;
  return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
}

export default function SeatPicker({ ev }) {
  const { data, reload } = useApi(`/events/${ev.slug}/seatmap`);
  const { add, items } = useCart();
  const navigate = useNavigate();
  const [sel, setSel] = useState([]);
  const [zones, setZones] = useState({});
  const [focus, setFocus] = useState(null);
  const [tip, setTip] = useState(null);
  const [best, setBest] = useState({ count: 2, maxPrice: '', accessible: false });
  const [msg, setMsg] = useState(null);
  const wrap = useRef(null);

  // locurile se ocupă în timp real: reîmprospătăm la 15 secunde cât timp pagina e vizibilă
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && reload(), 15_000);
    return () => clearInterval(t);
  }, [reload]);

  const view = useMemo(() => {
    if (!data) return null;
    const map = data.map;
    const cats = new Map(map.categories.map((c) => [c.id, c]));
    const taken = new Set(data.taken);
    const seats = new Map();
    for (const s of map.sections) for (const seat of sectionSeats(s, cats)) seats.set(seat.id, { ...seat, sectionId: s.id, price: seat.cat?.price ?? 0 });
    const free = new Map(map.categories.map((c) => [c.id, 0]));
    for (const seat of seats.values()) if (!taken.has(seat.id) && seat.cat) free.set(seat.cat.id, free.get(seat.cat.id) + 1);
    for (const z of map.sections.filter((x) => x.kind === 'standing')) free.set(z.category, (free.get(z.category) || 0) + (data.zones[z.id] || 0));
    return { map, cats, taken, seats, free, box: bounds(map) };
  }, [data]);

  // locurile din coș pentru acest eveniment nu pot fi alese din nou
  const inCart = useMemo(() => new Set(items.filter((i) => i.type === 'seats' && i.slug === ev.slug).flatMap((i) => i.seats || [])), [items, ev.slug]);

  // dacă cineva a luat între timp un loc ales, îl scoatem din selecție
  useEffect(() => {
    if (!view || !sel.some((id) => view.taken.has(id))) return;
    setSel(sel.filter((id) => !view.taken.has(id)));
    setMsg(t('Unul dintre locurile alese tocmai a fost cumpărat de altcineva. Alege altul.'));
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view) return <div className="seatpick-skeleton" aria-busy="true" />;
  const { map, cats, taken, seats, free, box } = view;
  const zoneList = map.sections.filter((s) => s.kind === 'standing');
  const zoneQty = Object.values(zones).reduce((a, b) => a + b, 0);
  const count = sel.length + zoneQty;
  const selSeats = sel.map((id) => seats.get(id)).filter(Boolean);
  const total = selSeats.reduce((t, s) => t + s.price, 0) + zoneList.reduce((t, z) => t + (zones[z.id] || 0) * (cats.get(z.category)?.price || 0), 0);
  const prices = [...new Set(map.categories.map((c) => c.price))].sort((a, b) => a - b);

  const toggle = (seat) => {
    setMsg(null);
    if (sel.includes(seat.id)) return setSel(sel.filter((x) => x !== seat.id));
    if (count >= MAX) return setMsg(t('Poți alege cel mult {n} locuri pe comandă.', { n: MAX }));
    setSel([...sel, seat.id]);
  };

  const findBest = async () => {
    setMsg(null);
    try {
      const r = await api(`/events/${ev.slug}/seats/best`, { method: 'POST', body: { count: best.count, maxPrice: best.maxPrice || undefined, accessible: best.accessible } });
      const pick = r.seats.filter((id) => !inCart.has(id));
      setSel(pick);
      setZones({});
    } catch (e) {
      setMsg(e.message);
    }
  };

  const submit = (goCheckout) => {
    const short = selSeats.map((s) => `${s.row}${s.n}`);
    const zonesOut = Object.entries(zones)
      .filter(([, q]) => q > 0)
      .map(([sectionId, qty]) => ({ sectionId, qty }));
    add(
      {
        type: 'seats',
        slug: ev.slug,
        title: ev.title,
        tierName: count === 1 && selSeats[0] ? selSeats[0].label : plural(count, 'loc', 'locuri'),
        seats: sel,
        zones: zonesOut,
        seatLabels: [...short, ...zonesOut.map((z) => `${z.qty}× ${map.sections.find((s) => s.id === z.sectionId)?.name}`)],
        qty: count,
        total,
        unitPrice: count ? total / count : 0,
        date: ev.start,
        start: ev.start,
        end: ev.end,
        palette: ev.palette,
      },
      { open: !goCheckout }
    );
    setSel([]);
    setZones({});
    if (goCheckout) navigate('/checkout');
  };

  const onHover = (e, seat, state) => {
    const r = wrap.current.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, seat, state });
  };

  return (
    <div className="seatpick" id="bilete">
      <div className="seatpick-legend" role="group" aria-label={t('Categorii de preț')}>
        {map.categories.map((c) => (
          <button key={c.id} type="button" className={`seat-cat ${focus === c.id ? 'is-active' : ''}`} onClick={() => setFocus(focus === c.id ? null : c.id)} aria-pressed={focus === c.id}>
            <i style={{ background: c.color }} />
            <span>
              <strong>{t(c.name)}</strong>
              <span className="dim small">
                {money(c.price)} · {free.get(c.id) ? t('{n} libere', { n: free.get(c.id) }) : t('epuizat')}
              </span>
            </span>
          </button>
        ))}
        <span className="seat-key small dim">
          <i className="k-taken" /> {t('ocupat')} <i className="k-sel" /> {t('ales')} <i className="k-acc" /> {t('accesibil')}
        </span>
      </div>

      <div className="seatpick-map" ref={wrap} onPointerLeave={() => setTip(null)}>
        <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="group" aria-label={`${t('Harta sălii')} ${map.name}`}>
          <g transform={`translate(${map.stage.x} ${map.stage.y})`} className="sp-stage">
            <rect width={map.stage.w} height={map.stage.h} rx="10" />
            <text x={map.stage.w / 2} y={map.stage.h / 2 + 5} textAnchor="middle">
              {map.stage.label}
            </text>
          </g>
          {map.sections.map((s) => {
            const { w, h } = sectionSize(s);
            if (s.kind === 'standing') {
              const c = cats.get(s.category);
              const left = data.zones[s.id] || 0;
              return (
                <g key={s.id} transform={sectionTransform(s)} className={`sp-zone ${focus && focus !== s.category ? 'is-dim' : ''} ${zones[s.id] ? 'is-sel' : ''}`}>
                  <rect width={w} height={h} rx="12" style={{ fill: c?.color, stroke: c?.color }} />
                  <text x={w / 2} y={h / 2 - 4} textAnchor="middle" className="sp-zone-name">
                    {s.name}
                  </text>
                  <text x={w / 2} y={h / 2 + 14} textAnchor="middle" className="sp-zone-cap">
                    {left ? t('{n} locuri în picioare', { n: left }) : t('epuizat')}
                  </text>
                </g>
              );
            }
            const list = [...seats.values()].filter((x) => x.sectionId === s.id);
            return (
              <g key={s.id} transform={sectionTransform(s)}>
                <text x={w / 2} y={-12} textAnchor="middle" className="sp-section-name">
                  {s.name}
                </text>
                {Array.from({ length: s.rows }, (_, r) => (
                  <text key={r} x={-14} y={r * ROW_GAP + ROW_GAP / 2 + 4} textAnchor="middle" className="sp-row-label">
                    {rowLabel(s.rowStart, r)}
                  </text>
                ))}
                {list.map((seat) => {
                  const isTaken = taken.has(seat.id) || seat.blocked;
                  const isCart = inCart.has(seat.id);
                  const isSel = sel.includes(seat.id);
                  const state = isTaken ? 'taken' : isCart ? 'cart' : isSel ? 'sel' : 'free';
                  const dim = focus && seat.cat?.id !== focus && state === 'free';
                  const props = {
                    className: `sp-seat is-${state} ${dim ? 'is-dim' : ''}`,
                    style: state === 'free' || state === 'sel' ? { '--c': seat.cat?.color } : undefined,
                  };
                  const shape = seat.acc ? <rect x={seat.cx - SEAT_R} y={seat.cy - SEAT_R} width={SEAT_R * 2} height={SEAT_R * 2} rx="3" {...props} /> : <circle cx={seat.cx} cy={seat.cy} r={SEAT_R} {...props} />;
                  const interactive = state === 'free' || state === 'sel';
                  return (
                    <g
                      key={seat.id}
                      onPointerEnter={(e) => onHover(e, seat, state)}
                      onClick={interactive ? () => toggle(seat) : undefined}
                      onKeyDown={interactive ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(seat)) : undefined}
                      tabIndex={interactive ? 0 : -1}
                      role="checkbox"
                      aria-checked={isSel}
                      aria-disabled={!interactive}
                      aria-label={`${t('Rând {r}, loc {n}', { r: seat.row, n: seat.n })}, ${t(seat.cat?.name || '')}, ${money(seat.price)}${seat.acc ? `, ${t('accesibil')}` : ''}${isTaken ? `, ${t('ocupat')}` : isCart ? `, ${t('deja în coș')}` : ''}`}
                      className="sp-hit"
                    >
                      <circle cx={seat.cx} cy={seat.cy} r={SEAT_R + 4} className="sp-target" />
                      {shape}
                      {isSel && <path d={`M${seat.cx - 4},${seat.cy}l3,3l5,-6`} className="sp-check" />}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
        {tip && (
          <div className="viz-tip seat-tip" style={{ left: tip.x, top: tip.y }}>
            <strong>{t('Rând {r} · Loc {n}', { r: tip.seat.row, n: tip.seat.n })}</strong>
            <span className="small">
              {t(tip.seat.cat?.name || '')} · {money(tip.seat.price)}
            </span>
            {tip.seat.acc && (
              <span className="small with-icon">
                <Accessibility size={12} /> {t('Loc accesibil')}
              </span>
            )}
            {tip.state === 'taken' && <span className="dim small">{t('Ocupat')}</span>}
            {tip.state === 'cart' && <span className="dim small">{t('Deja în coșul tău')}</span>}
          </div>
        )}
      </div>

      <div className="seatpick-best">
        <span className="small">{t('Caut')}</span>
        <Stepper value={best.count} min={1} max={MAX} onChange={(v) => setBest((b) => ({ ...b, count: v }))} label={t('Număr de locuri')} />
        <span className="small">{t('locuri alăturate')}</span>
        <select value={best.maxPrice} onChange={(e) => setBest((b) => ({ ...b, maxPrice: e.target.value }))} aria-label={t('Preț maxim pe loc')}>
          <option value="">{t('la orice preț')}</option>
          {prices.map((p) => (
            <option key={p} value={p}>
              {t('până în {p} / loc', { p: money(p) })}
            </option>
          ))}
        </select>
        <Check checked={best.accessible} onChange={(v) => setBest((b) => ({ ...b, accessible: v }))}>
          <span className="small">{t('cu loc accesibil')}</span>
        </Check>
        <button type="button" className="btn btn-glass btn-sm" onClick={findBest}>
          <Sparkles size={15} /> {t('Cele mai bune locuri')}
        </button>
      </div>

      {zoneList.length > 0 && (
        <div className="seatpick-zones">
          {zoneList.map((z) => {
            const c = cats.get(z.category);
            const left = data.zones[z.id] || 0;
            return (
              <div key={z.id} className="tier">
                <div className="tier-main">
                  <div className="row-between">
                    <strong className="with-icon">
                      <i className="seat-dot" style={{ background: c?.color }} /> {z.name} · {t('în picioare')}
                    </strong>
                    <strong>{money(c?.price || 0)}</strong>
                  </div>
                  <span className="dim small">{left ? t('{n} locuri rămase', { n: left }) : t('Epuizat')}</span>
                </div>
                <Stepper value={zones[z.id] || 0} min={0} max={Math.min(left, MAX - count + (zones[z.id] || 0))} onChange={(v) => setZones((q) => ({ ...q, [z.id]: v }))} label={`${t('Bilete')} ${z.name}`} />
              </div>
            );
          })}
        </div>
      )}

      <div className="seatpick-sel">
        {selSeats.length > 0 && (
          <ul className="seat-chips">
            {selSeats.map((s) => (
              <li key={s.id}>
                <i style={{ background: s.cat?.color }} />
                {s.row}
                {s.n} <span className="dim">· {money(s.price)}</span>
                <button type="button" onClick={() => toggle(s)} aria-label={`${t('Renunță la')} ${s.label}`}>
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {msg && <p className="form-error small">{msg}</p>}
        <div className="tickets-total">
          <div>
            <span className="dim small">{count ? plural(count, 'loc ales', 'locuri alese') : t('Alege locurile pe hartă')}</span>
            <strong className="total-value">{money(total)}</strong>
          </div>
          <div className="booking-ctas">
            <button className="btn btn-ghost" disabled={!count} onClick={() => submit(false)}>
              {t('Adaugă în coș')}
            </button>
            <button className="btn btn-primary" disabled={!count} onClick={() => submit(true)}>
              {t('Cumpără')} <ArrowRight size={18} />
            </button>
          </div>
        </div>
        <p className="dim small">{t('Locurile se rezervă 15 minute după ce începi plata. Până atunci le poate lua oricine.')}</p>
      </div>
    </div>
  );
}
