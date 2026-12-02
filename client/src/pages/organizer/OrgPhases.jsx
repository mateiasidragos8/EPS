// Faze de preț programate pe categorii: Early Bird → Standard → Ultima șansă.
// O fază se încheie la o dată sau după un număr de bilete vândute (cumulat); ultima fază rămâne până la final.
import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Wand2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { moneyRON as money, num } from '../../lib/format.js';

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const today = () => new Date().toISOString().slice(0, 10);
const round5 = (n) => Math.max(0, Math.round(n / 5) * 5);

export default function OrgPhases({ d, slug }) {
  const ev = d.event;
  const [tiers, setTiers] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => api(`/org/${slug}/events/${ev.slug}/phases`).then((r) => setTiers(r.tiers.map((t) => ({ ...t, phases: t.phases.map((p) => ({ ...p, mode: p.untilSold ? 'sold' : 'date' })) })))), [slug, ev.slug]);
  useEffect(() => {
    load();
  }, [load]);
  if (!tiers) return null;
  if (ev.seated || d.upgrades?.seated) return <p className="dim">Evenimentul se vinde pe hartă de locuri: prețurile se stabilesc pe categoriile hărții.</p>;

  const upd = (ti, fn) => setTiers((x) => x.map((t, i) => (i === ti ? { ...t, phases: fn(t.phases) } : t)));
  const setPh = (ti, pi, p) => upd(ti, (ph) => ph.map((y, j) => (j === pi ? { ...y, ...p } : y)));
  const template = (ti) => {
    const t = tiers[ti];
    const end1 = addDays(today(), 14);
    const end2 = addDays(ev.start, -7) > end1 ? addDays(ev.start, -7) : addDays(end1, 1);
    upd(ti, () => [
      { name: 'Early Bird', price: round5(t.basePrice * 0.8), mode: 'date', until: end1, untilSold: '' },
      { name: 'Standard', price: t.basePrice, mode: 'date', until: end2, untilSold: '' },
      { name: 'Ultima șansă', price: round5(t.basePrice * 1.15), mode: 'date', until: '', untilSold: '' },
    ]);
  };
  const save = async () => {
    setMsg(null);
    const body = {};
    for (const t of tiers) {
      body[t.id] = t.phases.map((p, i) => {
        const last = i === t.phases.length - 1;
        return { name: p.name, price: Number(p.price), until: !last && p.mode === 'date' ? p.until || null : null, untilSold: !last && p.mode === 'sold' ? Number(p.untilSold) || null : null };
      });
    }
    try {
      await api(`/org/${slug}/events/${ev.slug}/phases`, { method: 'PUT', body: { tiers: body } });
      setMsg({ ok: true, text: 'Salvat. Prețul curent se schimbă singur la finalul fiecărei faze, pe site, în coș, la casa de bilete și în coada virtuală.' });
      load();
    } catch (x) {
      setMsg({ ok: false, text: x.message });
    }
  };

  return (
    <div className="dash-stack">
      <p className="muted">
        Programează creșterea prețului: fiecare fază se încheie la o dată sau după un număr de bilete vândute în categorie (cumulat), apoi începe automat următoarea. Pe pagina evenimentului apare
        faza curentă, cu numărătoare inversă sau câte bilete mai sunt la prețul ăsta.
      </p>
      {tiers.map((t, ti) => (
        <section key={t.id} className="viz-card phase-card">
          <div className="row-between">
            <div>
              <h3 className="h4">{t.name}</h3>
              <span className="dim small">
                Preț de bază {money(t.basePrice)} · {num(t.sold)} vândute
                {t.active && ` · acum: ${t.active.name} (${money(t.active.price)})`}
              </span>
            </div>
            {!t.phases.length && (
              <button type="button" className="btn btn-glass btn-sm" onClick={() => template(ti)}>
                <Wand2 size={14} /> Early Bird → Standard → Ultima șansă
              </button>
            )}
          </div>
          {t.phases.length > 0 && (
            <div className="phase-rows">
              {t.phases.map((p, pi) => {
                const last = pi === t.phases.length - 1;
                const isActive = t.active?.index === pi;
                return (
                  <div key={pi} className={`phase-row ${isActive ? 'is-active' : ''}`}>
                    <span className="phase-idx">{pi + 1}</span>
                    <input value={p.name} onChange={(e) => setPh(ti, pi, { name: e.target.value })} aria-label="Numele fazei" maxLength={40} />
                    <label className="phase-price">
                      <input type="number" min="0" value={p.price} onChange={(e) => setPh(ti, pi, { price: e.target.value })} aria-label="Preț" />
                      <span className="dim">RON</span>
                    </label>
                    {last ? (
                      <span className="dim small phase-end">până la final</span>
                    ) : (
                      <span className="phase-end">
                        <select value={p.mode} onChange={(e) => setPh(ti, pi, { mode: e.target.value })} aria-label="Se încheie">
                          <option value="date">până la data</option>
                          <option value="sold">până la bilete vândute</option>
                        </select>
                        {p.mode === 'date' ? (
                          <input type="date" value={p.until || ''} max={ev.start} onChange={(e) => setPh(ti, pi, { until: e.target.value })} aria-label="Data de final" />
                        ) : (
                          <input type="number" min="1" value={p.untilSold || ''} onChange={(e) => setPh(ti, pi, { untilSold: e.target.value })} aria-label="Bilete vândute" placeholder="ex. 200" />
                        )}
                      </span>
                    )}
                    {isActive ? <span className="tag is-live">acum</span> : <span />}
                    <button type="button" className="icon-btn" onClick={() => upd(ti, (ph) => ph.filter((_, j) => j !== pi))} aria-label="Șterge faza">
                      <Trash2 size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {t.phases.length > 0 && t.phases.length < 6 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => upd(ti, (ph) => [...ph, { name: `Faza ${ph.length + 1}`, price: t.basePrice, mode: 'date', until: '', untilSold: '' }])}>
              <Plus size={14} /> Fază
            </button>
          )}
        </section>
      ))}
      <div className="row-actions">
        <button className="btn btn-primary" onClick={save}>
          Salvează fazele
        </button>
        {msg && <span className={msg.ok ? 'dim small' : 'form-error'}>{msg.text}</span>}
      </div>
    </div>
  );
}
