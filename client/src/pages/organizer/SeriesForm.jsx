// Rândurile de reprezentații (dată, oră, sală din bibliotecă / altă locație, vânzare pe hartă) — folosite la
// crearea turneului și la adăugarea unei reprezentații noi.
import { useState } from 'react';
import { Plus, Trash2, Armchair } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field } from '../../components/ui.jsx';
import { num } from '../../lib/format.js';

export const emptyShow = () => ({ start: '', time: '', hallId: '', venueName: '', city: '', seated: false });

export function HallSelect({ halls, value, onChange }) {
  const lib = halls.filter((h) => h.public);
  const mine = halls.filter((h) => !h.public);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Sala">
      <option value="">Altă locație…</option>
      {mine.length > 0 && (
        <optgroup label="Sălile mele">
          {mine.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name} · {h.city} · {num(h.capacity.total)} locuri{h.hasPlan ? ' · plan' : ''}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Biblioteca de săli">
        {lib.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name} · {h.city} · {num(h.capacity.total)} locuri{h.hasPlan ? ' · plan' : ''}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

/** Un rând de reprezentație. `onRemove` lipsește când e singurul rând. */
export function ShowRow({ s, halls, onChange, onRemove, minDate }) {
  const hall = halls.find((h) => h.id === s.hallId);
  const generic = !hall || hall.city === 'Oricare' || /^Șablon/.test(hall.name);
  return (
    <div className="show-row">
      <input type="date" value={s.start} min={minDate} onChange={(e) => onChange({ start: e.target.value })} aria-label="Data" required />
      <input type="time" value={s.time} onChange={(e) => onChange({ time: e.target.value })} aria-label="Ora" />
      <HallSelect halls={halls} value={s.hallId} onChange={(hallId) => onChange({ hallId, seated: Boolean(halls.find((h) => h.id === hallId)?.hasPlan) })} />
      {generic ? (
        <>
          <input value={s.venueName} onChange={(e) => onChange({ venueName: e.target.value })} placeholder="Locația (ex. Teatrul Liric)" aria-label="Locația" />
          <input value={s.city} onChange={(e) => onChange({ city: e.target.value })} placeholder="Orașul" aria-label="Orașul" />
        </>
      ) : (
        <span className="dim small show-hall">
          {hall.city}
          {hall.address ? ` · ${hall.address}` : ''}
        </span>
      )}
      {hall?.hasPlan ? (
        <label className="show-seated" title="Vânzare pe hartă: cumpărătorul își alege locul">
          <input type="checkbox" checked={s.seated} onChange={(e) => onChange({ seated: e.target.checked })} /> <Armchair size={14} /> pe hartă
        </label>
      ) : (
        <span />
      )}
      {onRemove ? (
        <button type="button" className="icon-btn icon-btn-sm" onClick={onRemove} aria-label="Șterge reprezentația">
          <Trash2 size={14} />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

/** Formular mic: sală nouă fără plan (nume, oraș, capacitate). */
export function NewHall({ slug, onCreated }) {
  const [f, setF] = useState(null);
  const [err, setErr] = useState(null);
  if (!f)
    return (
      <button type="button" className="linklike with-icon small" onClick={() => setF({ name: '', city: '', capacity: '' })}>
        <Plus size={13} /> Sală nouă (fără plan de locuri)
      </button>
    );
  const save = async () => {
    setErr(null);
    try {
      const h = await api(`/org/${slug}/halls`, { method: 'POST', body: { ...f, capacity: Number(f.capacity) || 0 } });
      setF(null);
      onCreated(h);
    } catch (x) {
      setErr(x.message);
    }
  };
  return (
    <div className="new-hall">
      <Field label="Numele sălii">
        <input value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} />
      </Field>
      <Field label="Orașul">
        <input value={f.city} onChange={(e) => setF((x) => ({ ...x, city: e.target.value }))} />
      </Field>
      <Field label="Capacitate">
        <input type="number" min="0" value={f.capacity} onChange={(e) => setF((x) => ({ ...x, capacity: e.target.value }))} />
      </Field>
      <span className="row-actions">
        <button type="button" className="btn btn-glass btn-sm" onClick={save}>
          Salvează sala
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setF(null)}>
          Renunță
        </button>
      </span>
      {err && <p className="form-error">{err}</p>}
      <p className="dim small span-all">Pentru o sală cu locuri numerotate, desenează planul în „Hărți de locuri” și apasă „Salvează ca sală”.</p>
    </div>
  );
}
