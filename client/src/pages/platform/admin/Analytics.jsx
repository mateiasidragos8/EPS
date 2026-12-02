// Panou → Statistici: vânzări în timp real, pâlnie de conversie, canale, campanii, prognoză și intrări la porți.
import { useCallback, useEffect, useState } from 'react';
import { Radio, RefreshCcw } from 'lucide-react';
import { Chip, Check } from '../../../components/ui.jsx';
import { AreaChart, BarList, ChartCard, ColumnChart, HeroFigure, Meter, StatTile, fmtMoney, fmtNum } from '../../../components/charts.jsx';

const RANGES = [
  ['24h', 'Ultimele 24h'],
  ['7d', '7 zile'],
  ['30d', '30 zile'],
  ['all', 'Tot'],
];

const ago = (iso) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'acum';
  if (s < 3600) return `acum ${Math.floor(s / 60)} min`;
  if (s < 86_400) return `acum ${Math.floor(s / 3600)} h`;
  return new Date(iso).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' });
};

export default function Analytics({ call, scope = 'platform' }) {
  const [range, setRange] = useState('7d');
  const [event, setEvent] = useState('');
  const [loadtest, setLoadtest] = useState(false);
  const [live, setLive] = useState(true);
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);

  const load = useCallback(() => {
    const q = new URLSearchParams({ range, ...(event ? { event } : {}), ...(loadtest ? { loadtest: '1' } : {}) });
    return call(`/admin/analytics?${q}`)
      .then((x) => {
        setD(x);
        setErr(null);
      })
      .catch((e) => setErr(e.message));
  }, [call, range, event, loadtest]);

  useEffect(() => {
    load();
    if (!live) return undefined;
    const t = setInterval(load, 10_000); // actualizare automată la 10 secunde
    return () => clearInterval(t);
  }, [load, live]);

  if (err && !d) return <p className="form-error">{err}</p>;
  if (!d) return null;
  const k = d.kpis;
  const series = d.series.map((p) => ({ t: p.t, value: p.revenue, tickets: p.tickets, orders: p.orders }));
  const funnelTop = d.funnel[0]?.value || 0;
  const periodLabel = { '24h': 'față de ziua anterioară', '7d': 'față de cele 7 zile anterioare', '30d': 'față de cele 30 zile anterioare', all: '' }[d.range];

  return (
    <div className="dash">
      <div className="dash-filters">
        <div className="chips-scroll">
          {RANGES.map(([v, l]) => (
            <Chip key={v} active={range === v} onClick={() => setRange(v)}>
              {l}
            </Chip>
          ))}
        </div>
        <select value={event} onChange={(e) => setEvent(e.target.value)} aria-label="Eveniment">
          <option value="">Toate evenimentele</option>
          {d.events.map((e) => (
            <option key={e.slug} value={e.slug}>
              {e.title}
            </option>
          ))}
        </select>
        {scope === 'platform' && (
          <Check checked={loadtest} onChange={setLoadtest}>
            <span className="small">Include testele de încărcare</span>
          </Check>
        )}
        <button type="button" className={`viz-toggle ${live ? 'is-on' : ''}`} onClick={() => setLive((x) => !x)} aria-pressed={live}>
          {live ? <Radio size={14} /> : <RefreshCcw size={14} />} {live ? 'Live · 10s' : 'Pauză'}
        </button>
      </div>

      <div className="dash-top">
        <HeroFigure label={`Încasări${d.event ? ` · ${d.event.title}` : ''}`} value={fmtMoney(k.revenue)} delta={k.deltas.revenue} period={periodLabel} />
        <div className="viz-tiles">
          <StatTile label="Comenzi" value={fmtNum(k.orders)} delta={k.deltas.orders ?? undefined} />
          <StatTile label="Bilete" value={fmtNum(k.tickets)} delta={k.deltas.tickets ?? undefined} />
          <StatTile label="Coș mediu" value={fmtMoney(k.aov)} hint="per comandă" />
          <StatTile label="Conversie" value={k.conversion === null ? '—' : `${k.conversion.toLocaleString('ro-RO')}%`} hint={`din ${fmtNum(k.visitors)} vizitatori urmăriți`} />
          <StatTile label="Pe site acum" value={fmtNum(k.activeNow)} hint="ultimele 5 minute" />
        </div>
      </div>

      <ChartCard
        title="Încasări în timp"
        subtitle={d.bucket === 'hour' ? 'pe ore' : 'pe zile'}
        table={{
          rows: series,
          columns: [
            { key: 't', label: d.bucket === 'hour' ? 'Ora' : 'Ziua', format: (v) => new Date(v).toLocaleString('ro-RO', d.bucket === 'hour' ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }) },
            { key: 'value', label: 'Încasări', format: fmtMoney },
            { key: 'orders', label: 'Comenzi', format: fmtNum },
            { key: 'tickets', label: 'Bilete', format: fmtNum },
          ],
        }}
      >
        {series.some((p) => p.value > 0) ? (
          <AreaChart data={series} bucket={d.bucket} extra={[{ key: 'orders', label: 'Comenzi' }, { key: 'tickets', label: 'Bilete' }]} />
        ) : (
          <p className="dim small viz-empty">Nicio vânzare în perioada aleasă.</p>
        )}
      </ChartCard>

      <div className="dash-grid">
        <ChartCard
          title="Pâlnia de cumpărare"
          subtitle="vizitatori unici, doar cu acord pentru statistici"
          table={{ rows: d.funnel, columns: [{ key: 'step', label: 'Pas' }, { key: 'value', label: 'Vizitatori', format: fmtNum }] }}
        >
          <BarList items={d.funnel.map((f) => ({ label: f.step, value: f.value, sub: funnelTop ? `${Math.round((f.value / funnelTop) * 100)}%` : null }))} />
          {d.untrackedOrders > 0 && <p className="dim small">+ {fmtNum(d.untrackedOrders)} comenzi de la vizitatori care n-au acceptat cookie-urile de statistici.</p>}
        </ChartCard>

        <ChartCard title="Canale de vânzare" subtitle="încasări pe sursă" table={{ rows: d.channels, columns: [{ key: 'key', label: 'Canal' }, { key: 'orders', label: 'Comenzi' }, { key: 'revenue', label: 'Încasări', format: fmtMoney }] }}>
          <BarList items={d.channels.map((c) => ({ label: c.key, value: c.revenue, sub: `${c.orders} com.` }))} format={fmtMoney} />
        </ChartCard>

        <ChartCard title="Ce se vinde" subtitle="încasări pe produs" table={{ rows: d.types, columns: [{ key: 'key', label: 'Produs' }, { key: 'qty', label: 'Cantitate' }, { key: 'revenue', label: 'Încasări', format: fmtMoney }] }}>
          <BarList items={d.types.map((c) => ({ label: c.key, value: c.revenue, sub: `${fmtNum(c.qty)} buc.` }))} format={fmtMoney} />
        </ChartCard>

        <ChartCard title="Orașe" subtitle="de unde cumpără fanii" table={{ rows: d.cities, columns: [{ key: 'key', label: 'Oraș' }, { key: 'orders', label: 'Comenzi' }, { key: 'revenue', label: 'Încasări', format: fmtMoney }] }}>
          <BarList items={d.cities.map((c) => ({ label: c.key, value: c.orders, sub: fmtMoney(c.revenue) }))} empty="Orașul apare după primele comenzi cu adresă." />
        </ChartCard>

        <ChartCard title="Campanii" subtitle="comenzi atribuite (utm_campaign)" table={{ rows: d.campaigns, columns: [{ key: 'key', label: 'Campanie' }, { key: 'orders', label: 'Comenzi' }, { key: 'revenue', label: 'Încasări', format: fmtMoney }] }}>
          <BarList items={d.campaigns.map((c) => ({ label: c.key, value: c.revenue, sub: `${c.orders} com.` }))} format={fmtMoney} empty="Nicio comandă din campanii încă. Trimite una din tabul Marketing." />
        </ChartCard>

        <ChartCard title="Coduri promoționale" subtitle="utilizări" table={{ rows: d.promos, columns: [{ key: 'code', label: 'Cod' }, { key: 'uses', label: 'Utilizări' }, { key: 'revenue', label: 'Încasări', format: fmtMoney }] }}>
          <BarList items={d.promos.map((p) => ({ label: p.code, value: p.uses, sub: fmtMoney(p.revenue) }))} empty="Niciun cod folosit încă." />
        </ChartCard>
      </div>

      <div className="dash-grid dash-grid-2">
        <section className="viz-card">
          <header className="viz-head">
            <div>
              <h3 className="h4">Vânzări live</h3>
              <p className="dim small">ultimele comenzi plătite</p>
            </div>
            {live && <span className="live-dot" aria-label="actualizare automată" />}
          </header>
          {!d.live.length && <p className="dim small">Nicio comandă încă.</p>}
          <ul className="live-feed">
            {d.live.map((o, i) => (
              <li key={i}>
                <span>
                  <strong>{o.who}</strong>
                  {o.city && <span className="dim"> · {o.city}</span>}
                  <span className="dim small d-block">{o.what}</span>
                </span>
                <span className="live-side">
                  <strong>{fmtMoney(o.total)}</strong>
                  <span className="dim small">
                    {ago(o.at)} · {o.source}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <div className="dash-stack">
          {d.forecast ? (
            <section className="viz-card">
              <header className="viz-head">
                <div>
                  <h3 className="h4">Prognoză · {d.forecast.event}</h3>
                  <p className="dim small">pe baza ritmului din ultimele 7 zile</p>
                </div>
              </header>
              <div className="forecast">
                <div className="row-between small">
                  <span>
                    <strong>{fmtNum(d.forecast.sold)}</strong> <span className="dim">din {fmtNum(d.forecast.capacity)} vândute</span>
                  </span>
                  <span className="dim">{d.forecast.capacity ? Math.round((d.forecast.sold / d.forecast.capacity) * 100) : 0}%</span>
                </div>
                <Meter value={d.forecast.sold} max={d.forecast.capacity} label="Bilete vândute din capacitate" />
                <dl className="forecast-facts">
                  <div>
                    <dt className="dim small">Ritm</dt>
                    <dd>{fmtNum(d.forecast.velocityPerDay)} bilete / zi</dd>
                  </div>
                  <div>
                    <dt className="dim small">Până la eveniment</dt>
                    <dd>{d.forecast.daysToEvent} zile</dd>
                  </div>
                  <div>
                    <dt className="dim small">Estimare finală</dt>
                    <dd>
                      {fmtNum(d.forecast.projectedSold)} ({d.forecast.projectedPct ?? '—'}%)
                    </dd>
                  </div>
                  <div>
                    <dt className="dim small">Sold out</dt>
                    <dd>{d.forecast.sellOutDate ? new Date(d.forecast.sellOutDate).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long' }) : 'nu la ritmul actual'}</dd>
                  </div>
                  {d.forecast.checkInRate !== null && (
                    <div>
                      <dt className="dim small">Check-in</dt>
                      <dd>{d.forecast.checkInRate}% din bilete scanate</dd>
                    </div>
                  )}
                </dl>
              </div>
            </section>
          ) : (
            <section className="viz-card">
              <h3 className="h4">Prognoză de sold out</h3>
              <p className="dim small">Alege un eveniment din filtru ca să vezi ritmul de vânzare, estimarea finală și data probabilă de sold out.</p>
            </section>
          )}
          <ChartCard title="Intrări la porți" subtitle="scanări pe oră, ultimele 24h" table={{ rows: d.entries, columns: [{ key: 't', label: 'Ora', format: (v) => new Date(v).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) }, { key: 'scans', label: 'Scanări' }] }}>
            {d.entries.some((e) => e.scans) ? <ColumnChart data={d.entries.map((e) => ({ t: e.t, value: e.scans }))} bucket="hour" label="Scanări" /> : <p className="dim small viz-empty">Nicio scanare în ultimele 24h. Deschide Scanner porți ca să vezi intrările aici.</p>}
          </ChartCard>
        </div>
      </div>
    </div>
  );
}
