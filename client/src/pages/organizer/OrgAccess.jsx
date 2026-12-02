// Accesibilitate: biletul gratuit pentru însoțitor, informațiile de acces, cererile de aprobat.
import { useCallback, useEffect, useState } from 'react';
import { Accessibility, Check as CheckIcon, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field, Check, Chip } from '../../components/ui.jsx';
import { num } from '../../lib/format.js';

export default function OrgAccess({ d, slug }) {
  const ev = d.event;
  const [a, setA] = useState(null);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => api(`/org/${slug}/events/${ev.slug}/access`).then((x) => {
    setA(x);
    setF((cur) => cur || x.config);
  }), [slug, ev.slug]);
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [load]);
  if (!a || !f) return msg ? <p className="form-error">{msg}</p> : null;
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = async (e) => {
    e.preventDefault();
    try {
      const x = await api(`/org/${slug}/events/${ev.slug}/access`, { method: 'PUT', body: { ...f, quota: Number(f.quota) } });
      setA(x);
      setF(x.config);
      setMsg('Salvat.');
    } catch (err) {
      setMsg(err.message);
    }
  };
  const decide = async (r, approve) => {
    const note = approve ? '' : window.prompt('Motivul (îl vede cumpărătorul):', 'Certificatul nu a putut fi verificat.') ?? null;
    if (note === null) return;
    try {
      setA(await api(`/org/${slug}/events/${ev.slug}/access/requests/${r.id}`, { method: 'POST', body: { approve, note } }));
    } catch (err) {
      setMsg(err.message);
    }
  };
  const pending = a.requests.filter((r) => r.status === 'pending');
  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={save}>
        <h3 className="h4 with-icon">
          <Accessibility size={18} /> Acces pentru persoanele cu dizabilități
        </h3>
        <Check checked={f.companion} onChange={(v) => set({ companion: v })}>
          Bilet gratuit pentru însoțitor (un însoțitor pe bilet, locul lângă titular la sălile cu locuri numerotate)
        </Check>
        {f.companion && (
          <>
            <div className="chips-scroll">
              {Object.entries(a.modes).map(([k, l]) => (
                <Chip key={k} active={f.mode === k} onClick={() => set({ mode: k })}>
                  {l}
                </Chip>
              ))}
            </div>
            <p className="dim small">
              {f.mode === 'gate'
                ? 'Recomandat: cumpărătorul declară că are certificat de încadrare în grad de handicap și primește imediat biletul; controlorul verifică certificatul la intrare. Platforma nu stochează documente medicale.'
                : 'Cumpărătorul trimite numărul și valabilitatea certificatului, iar tu aprobi cererea aici. Datele certificatului se șterg automat la 7 zile după eveniment.'}
            </p>
            <Field label="Bilete de însoțitor disponibile" hint="Ocupă locuri din capacitatea evenimentului">
              <input type="number" min="1" value={f.quota} onChange={(e) => set({ quota: e.target.value })} />
            </Field>
          </>
        )}
        <Field label="Informații de acces (apar pe pagina evenimentului)" hint="Rampă, lift, toaletă adaptată, parcare, locuri pentru scaun rulant…">
          <textarea rows={3} value={f.info} onChange={(e) => set({ info: e.target.value })} />
        </Field>
        <button className="btn btn-primary">Salvează</button>
        {msg && <p className="dim small">{msg}</p>}
        <p className="dim small">Obligațiile legale (de exemplu gratuitatea pentru însoțitor) le verifici cu juristul tău; aici setezi doar cum le aplici la vânzare.</p>
      </form>

      <div className="dash-stack">
        <div className="viz-tiles">
          <div className="viz-tile">
            <span>Emise</span>
            <b>{num(a.stats.issued)}</b>
          </div>
          <div className="viz-tile">
            <span>De aprobat</span>
            <b>{num(a.stats.pending)}</b>
          </div>
          <div className="viz-tile">
            <span>Mai sunt</span>
            <b>{num(a.stats.left)}</b>
          </div>
          <div className="viz-tile">
            <span>Au intrat</span>
            <b>{num(a.stats.checkedIn)}</b>
          </div>
        </div>
        {pending.length > 0 && (
          <section className="viz-card">
            <h4 className="h5">Cereri de aprobat</h4>
            {pending.map((r) => (
              <div key={r.id} className="row-between access-req">
                <span>
                  <strong>{r.name}</strong> <span className="dim small">{r.email}</span>
                  <span className="d-block small">
                    Certificat {r.certificate || '—'}
                    {r.validUntil ? `, valabil până la ${r.validUntil}` : ''}
                  </span>
                </span>
                <span className="row-actions">
                  <button className="btn btn-glass btn-sm" onClick={() => decide(r, true)}>
                    <CheckIcon size={14} /> Aprobă
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => decide(r, false)}>
                    <X size={14} /> Respinge
                  </button>
                </span>
              </div>
            ))}
          </section>
        )}
        <section className="viz-card">
          <h4 className="h5">Bilete de însoțitor</h4>
          {!a.companions.length && <p className="dim small">Niciun bilet de însoțitor încă.</p>}
          {a.companions.map((c) => (
            <div key={c.id} className="row-between small access-req">
              <span>
                <strong>{c.holder}</strong> <span className="dim">· titular {c.holderCode}</span>
                <span className="d-block dim">
                  {c.code} · {c.seat}
                </span>
              </span>
              <span className={`tag ${c.checkedIn ? 'is-ok' : ''}`}>{c.checkedIn ? 'a intrat' : 'emis'}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
