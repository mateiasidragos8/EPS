// Grafice pentru panoul organizatorului — SVG/HTML simplu, fără bibliotecă.
// Reguli: o singură serie per grafic (culoarea de accent validată pe fundalul închis), linie 2px,
// arie 10%, bare ≤ 24px cu capăt rotunjit 4px, grilă hairline, text în culorile de text (niciodată în
// culoarea seriei), tooltip la hover și vedere tabel pentru fiecare grafic.
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ArrowDownRight, Minus, Table2 } from 'lucide-react';

const nf = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('ro-RO', { notation: 'compact', maximumFractionDigits: 1 });
export const fmtNum = (n) => (Math.abs(n) >= 10_000 ? compact.format(n) : nf.format(n));
export const fmtMoney = (n) => `${fmtNum(n)} RON`;

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const fmtTime = (iso, bucket) => {
  const d = new Date(iso);
  return bucket === 'hour' ? `${String(d.getHours()).padStart(2, '0')}:00` : d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' });
};

/** Tabel accesibil pentru orice grafic. */
function TableView({ rows, columns }) {
  return (
    <div className="viz-table">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c.key}>{c.format ? c.format(r[c.key], r) : r[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChartCard({ title, subtitle, children, table, actions }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="viz-card">
      <header className="viz-head">
        <div>
          <h3 className="h4">{title}</h3>
          {subtitle && <p className="dim small">{subtitle}</p>}
        </div>
        <div className="row-actions">
          {actions}
          {table && (
            <button type="button" className={`viz-toggle ${showTable ? 'is-on' : ''}`} onClick={() => setShowTable((s) => !s)} aria-pressed={showTable}>
              <Table2 size={14} /> Tabel
            </button>
          )}
        </div>
      </header>
      {showTable && table ? <TableView {...table} /> : children}
    </section>
  );
}

/** Cifra principală a paginii (una singură per vedere). */
export function HeroFigure({ label, value, delta, period }) {
  return (
    <div className="viz-hero">
      <span className="dim small">{label}</span>
      <strong>{value}</strong>
      <Delta value={delta} period={period} />
    </div>
  );
}

export function Delta({ value, period = 'față de perioada anterioară', upIsGood = true }) {
  if (value === null || value === undefined) return null;
  const dir = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  const good = dir === 'flat' ? null : (dir === 'up') === upIsGood;
  const Icon = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
  return (
    <span className={`viz-delta ${good === null ? '' : good ? 'is-good' : 'is-bad'}`}>
      <Icon size={14} aria-hidden="true" />
      {value > 0 ? '+' : ''}
      {value.toLocaleString('ro-RO')}% <span className="dim">{period}</span>
    </span>
  );
}

export function StatTile({ label, value, delta, hint }) {
  return (
    <div className="viz-tile">
      <span className="dim small">{label}</span>
      <strong>{value}</strong>
      {delta !== undefined ? <Delta value={delta} period="vs. anterior" /> : hint ? <span className="dim small">{hint}</span> : null}
    </div>
  );
}

/** Arie + linie, cu crosshair și tooltip. data: [{ t, value, ...extra }] */
export function AreaChart({ data, bucket, format = fmtMoney, extra = [] }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 230;
  const P = { l: 56, r: 14, t: 14, b: 28 };
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const x = (i) => P.l + (data.length <= 1 ? (W - P.l - P.r) / 2 : (i * (W - P.l - P.r)) / (data.length - 1));
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const labelIdx = data.length > 2 ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : data.map((_, i) => i);
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  const h = hover !== null ? data[hover] : null;
  const last = data.length - 1;
  return (
    <div className="viz-plot" ref={ref}>
      <svg width={W} height={H} role="img" aria-label="Grafic încasări în timp" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((tv) => (
          <g key={tv}>
            <line x1={P.l} x2={W - P.r} y1={y(tv)} y2={y(tv)} className="viz-grid" />
            <text x={P.l - 8} y={y(tv) + 4} textAnchor="end" className="viz-axis">
              {fmtNum(tv)}
            </text>
          </g>
        ))}
        {labelIdx.map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} className="viz-axis">
            {fmtTime(data[i].t, bucket)}
          </text>
        ))}
        <path d={area} className="viz-area" />
        <path d={line} className="viz-line" />
        {/* eticheta de final: valoarea ultimului punct */}
        {data[last]?.value > 0 && hover === null && (
          <g>
            <circle cx={x(last)} cy={y(data[last].value)} r="4" className="viz-dot" />
          </g>
        )}
        {h && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={P.t} y2={y(0)} className="viz-cross" />
            <circle cx={x(hover)} cy={y(h.value)} r="5" className="viz-dot" />
          </g>
        )}
      </svg>
      {h && (
        <div className="viz-tip" style={{ left: Math.min(Math.max(x(hover), 90), W - 90) }}>
          <span className="dim small">{fmtTime(h.t, bucket)}</span>
          <strong>{format(h.value)}</strong>
          {extra.map((k) => (
            <span key={k.key} className="small">
              {k.label}: {fmtNum(h[k.key] || 0)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Coloane (ex. intrări pe oră), cu tooltip pe fiecare coloană. */
export function ColumnChart({ data, bucket, label = 'Valoare' }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 180;
  const P = { l: 40, r: 10, t: 12, b: 26 };
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const band = (W - P.l - P.r) / data.length;
  const bw = Math.min(24, Math.max(4, band - 2)); // ≤ 24px, 2px aer între coloane
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  return (
    <div className="viz-plot" ref={ref}>
      <svg width={W} height={H} role="img" aria-label={label}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={P.l} x2={W - P.r} y1={y(f * max)} y2={y(f * max)} className="viz-grid" />
            <text x={P.l - 6} y={y(f * max) + 4} textAnchor="end" className="viz-axis">
              {fmtNum(f * max)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = P.l + band * i + band / 2;
          const top = y(d.value);
          const hgt = y(0) - top;
          return (
            <g key={d.t} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={cx - band / 2} y={P.t} width={band} height={H - P.t - P.b} fill="transparent" />
              {d.value > 0 && <path d={`M${cx - bw / 2},${y(0)} V${top + Math.min(4, hgt)} Q${cx - bw / 2},${top} ${cx - bw / 2 + Math.min(4, hgt)},${top} H${cx + bw / 2 - Math.min(4, hgt)} Q${cx + bw / 2},${top} ${cx + bw / 2},${top + Math.min(4, hgt)} V${y(0)} Z`} className={`viz-col ${hover === i ? 'is-hover' : ''}`} />}
            </g>
          );
        })}
        {[0, Math.floor(data.length / 2), data.length - 1].map((i) => (
          <text key={i} x={P.l + band * i + band / 2} y={H - 8} textAnchor="middle" className="viz-axis">
            {fmtTime(data[i].t, bucket)}
          </text>
        ))}
      </svg>
      {hover !== null && (
        <div className="viz-tip" style={{ left: Math.min(Math.max(P.l + band * hover + band / 2, 70), W - 70) }}>
          <span className="dim small">{fmtTime(data[hover].t, bucket)}</span>
          <strong>
            {fmtNum(data[hover].value)} {label.toLowerCase()}
          </strong>
        </div>
      )}
    </div>
  );
}

/** Listă de bare orizontale (clasamente, pâlnie). Valoarea stă la capătul barei, în culoarea textului. */
export function BarList({ items, format = fmtNum, empty = 'Nu există date încă.' }) {
  if (!items.length) return <p className="dim small">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="viz-bars">
      {items.map((it) => (
        <li key={it.label} title={`${it.label}: ${format(it.value)}${it.sub ? ` · ${it.sub}` : ''}`}>
          <span className="viz-bar-label">{it.label}</span>
          <span className="viz-bar-track">
            <span className="viz-bar" style={{ width: `${Math.max(1, (it.value / max) * 100)}%` }} />
          </span>
          <span className="viz-bar-value">
            {format(it.value)}
            {it.sub && <span className="dim"> · {it.sub}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Indicator de progres (ex. bilete vândute din capacitate). Pista e o nuanță mai deschisă a aceleiași culori. */
export function Meter({ value, max, label }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="viz-meter" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}
