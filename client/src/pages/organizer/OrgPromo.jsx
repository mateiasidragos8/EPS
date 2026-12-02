// Coduri promoționale ale organizatorului (valabile doar la evenimentele lui).
import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field } from '../../components/ui.jsx';
import { moneyRON as money, num } from '../../lib/format.js';

export default function OrgPromo({ slug }) {
  const [d, setD] = useState(null);
  const empty = { code: '', type: 'percent', value: 10, eventSlugs: [], maxUses: '', perCustomer: 1, validTo: '' };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState(null);
  const load = useCallback(() => api(`/org/${slug}/promo`).then(setD).catch((e) => setErr(e.message)), [slug]);
  useEffect(() => {
    load();
  }, [load]);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const create = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await api(`/org/${slug}/promo`, { method: 'POST', body: f });
      setF(empty);
      load();
    } catch (x) {
      setErr(x.message);
    }
  };
  const toggle = async (p) => {
    await api(`/org/${slug}/promo/${p.id}`, { method: 'PATCH', body: { active: !p.active } });
    load();
  };
  if (!d) return err ? <p className="form-error">{err}</p> : null;
  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={create}>
        <h3 className="h4">Cod nou</h3>
        <div className="form-grid">
          <Field label="Cod">
            <input value={f.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="EARLY20" />
          </Field>
          <Field label="Reducere">
            <div className="input-group">
              <input type="number" min="1" value={f.value} onChange={(e) => set({ value: e.target.value })} />
              <select value={f.type} onChange={(e) => set({ type: e.target.value })} aria-label="Tip reducere">
                <option value="percent">%</option>
                <option value="fixed">RON</option>
              </select>
            </div>
          </Field>
          <Field label="Utilizări totale">
            <input type="number" min="0" value={f.maxUses} onChange={(e) => set({ maxUses: e.target.value })} placeholder="nelimitat" />
          </Field>
          <Field label="Valabil până la">
            <input type="date" value={f.validTo} onChange={(e) => set({ validTo: e.target.value })} />
          </Field>
          <Field label="Doar pentru" className="span-2" hint="Niciunul selectat = toate evenimentele tale (inclusiv cele viitoare).">
            <select multiple size={Math.min(4, Math.max(2, d.events.length))} value={f.eventSlugs} onChange={(e) => set({ eventSlugs: [...e.target.selectedOptions].map((o) => o.value) })}>
              {d.events.map((ev) => (
                <option key={ev.slug} value={ev.slug}>
                  {ev.title}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <button className="btn btn-primary">
          <Plus size={16} /> Creează codul
        </button>
        {err && <p className="form-error small">{err}</p>}
      </form>
      <section className="viz-card">
        <h3 className="h4">Codurile tale</h3>
        {!d.codes.length && <p className="dim small">Niciun cod încă.</p>}
        <ul className="inv-list">
          {d.codes.map((p) => (
            <li key={p.id}>
              <div className="row-between">
                <span>
                  <strong className="mono">{p.code}</strong>
                  <span className="dim small"> · {p.type === 'percent' ? `−${p.value}%` : `−${money(p.value)}`}</span>
                </span>
                <button type="button" className={`tag tag-btn ${p.active ? 'is-ok' : ''}`} onClick={() => toggle(p)} aria-pressed={p.active}>
                  {p.active ? 'activ' : 'oprit'}
                </button>
              </div>
              <span className="dim small">
                {num(p.uses)} utilizări{p.maxUses ? ` din ${num(p.maxUses)}` : ''} · {money(p.revenue || 0)} vânzări{p.validTo ? ` · până pe ${p.validTo}` : ''}
              </span>
            </li>
          ))}
        </ul>
        {d.vouchers > 0 && <p className="dim small">+ {d.vouchers} vouchere emise automat la anulări / amânări.</p>}
      </section>
    </div>
  );
}
