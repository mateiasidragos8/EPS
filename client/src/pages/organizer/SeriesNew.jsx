// Turneu / serie nouă: un spectacol, mai multe date și săli, aceleași categorii de bilete.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, Route, Repeat } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field, Check, Loader } from '../../components/ui.jsx';
import { ShowRow, NewHall, emptyShow } from './SeriesForm.jsx';

const today = () => new Date().toISOString().slice(0, 10);

export default function SeriesNew() {
  const [params] = useSearchParams();
  const org = params.get('org');
  const navigate = useNavigate();
  const [meta, setMeta] = useState(null);
  const [halls, setHalls] = useState([]);
  const [f, setF] = useState({
    title: '', category: 'teatru', description: '', lineup: '', time: '20:00',
    tiers: [{ name: 'General', price: 80, capacity: 200 }], shows: [emptyShow(), emptyShow()],
    exchange: { enabled: true, fee: 0, untilHours: 24 }, marketplace: false, installments: false, publish: true,
  });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));

  useEffect(() => {
    if (!org) return;
    api(`/org/${org}/dashboard`).then(setMeta).catch((e) => setErr(e.message));
    api(`/org/${org}/halls`)
      .then((r) => {
        setHalls(r.halls);
        // din biblioteca de săli („Turneu aici”): sala e preselectată la reprezentații
        const h = r.halls.find((x) => x.id === params.get('hall'));
        if (h) setF((x) => ({ ...x, shows: x.shows.map((s) => ({ ...s, hallId: h.id, seated: h.hasPlan })) }));
      })
      .catch(() => {});
  }, [org]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!org) return <div className="page container"><p className="form-error">Lipsește organizatorul.</p></div>;
  if (!meta) return err ? <div className="page container"><p className="form-error">{err}</p></div> : <Loader />;

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await api(`/org/${org}/series`, {
        method: 'POST',
        body: { ...f, lineup: f.lineup, tiers: f.tiers.map((t) => ({ ...t, price: Number(t.price), capacity: Number(t.capacity) })), performances: f.shows.map((s) => ({ ...s, time: s.time || f.time })) },
      });
      navigate(`/organizator/serie/${org}/${r.slug}${r.failed?.length ? `?skipped=${r.failed.length}` : ''}`);
    } catch (x) {
      const perf = x.fields?.performances;
      setErr(Array.isArray(perf) ? `${x.message} ${perf.map((p) => `Reprezentația ${p.index + 1}: ${Object.values(p.fields || {}).join(', ') || p.error}`).join(' · ')}` : `${x.message}${x.fields ? ` ${Object.values(x.fields).filter((v) => typeof v === 'string').join(' · ')}` : ''}`);
      setBusy(false);
    }
  };
  const updTier = (i, p) => set({ tiers: f.tiers.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const updShow = (i, p) => set({ shows: f.shows.map((s, j) => (j === i ? { ...s, ...p } : s)) });

  return (
    <div className="page">
      <form className="container org series-form" onSubmit={submit}>
        <Link to={`/organizator?org=${org}&view=series`} className="link-arrow is-back">
          <ArrowLeft size={16} /> Turnee și serii
        </Link>
        <header className="org-head">
          <div>
            <span className="eyebrow d-block">{meta.tenant.name}</span>
            <h1 className="display-md with-icon">
              <Route size={30} /> Turneu sau serie nouă
            </h1>
            <p className="muted">Același spectacol în mai multe date și orașe: descrierea și biletele le setezi o dată, iar fiecare reprezentație are sala și stocul ei.</p>
          </div>
        </header>

        <section className="form-card admin-form">
          <h2 className="h4">Spectacolul</h2>
          <div className="form-grid">
            <Field label="Nume" className="span-2">
              <input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="ex. Turneul național de stand-up" required />
            </Field>
            <Field label="Tip">
              <select value={f.category} onChange={(e) => set({ category: e.target.value })}>
                {Object.entries(meta.categories).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ora obișnuită">
              <input type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} />
            </Field>
            <Field label="Descriere" className="span-2">
              <textarea rows={3} value={f.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field label="Artiști / distribuție (separați prin virgulă)" className="span-2">
              <input value={f.lineup} onChange={(e) => set({ lineup: e.target.value })} />
            </Field>
          </div>
        </section>

        <section className="form-card admin-form">
          <h2 className="h4">Bilete (la fiecare reprezentație)</h2>
          <p className="dim small">La reprezentațiile vândute pe hartă de locuri, categoriile devin culorile pe care le pictezi peste planul sălii.</p>
          {f.tiers.map((t, i) => (
            <div key={i} className="input-group">
              <input value={t.name} onChange={(e) => updTier(i, { name: e.target.value })} placeholder="Categorie" aria-label="Categorie" required />
              <input type="number" min="0" value={t.price} onChange={(e) => updTier(i, { price: e.target.value })} aria-label="Preț (RON)" />
              <input type="number" min="1" value={t.capacity} onChange={(e) => updTier(i, { capacity: e.target.value })} aria-label="Bilete / reprezentație" />
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => set({ tiers: f.tiers.filter((_, j) => j !== i) })} disabled={f.tiers.length < 2} aria-label="Șterge categoria">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <p className="dim small">Coloane: nume · preț (RON) · bilete pe reprezentație.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ tiers: [...f.tiers, { name: '', price: 0, capacity: 50 }] })}>
            <Plus size={14} /> Categorie
          </button>
        </section>

        <section className="form-card admin-form">
          <div className="row-between">
            <h2 className="h4">Reprezentații</h2>
            <NewHall slug={org} onCreated={(h) => setHalls((x) => [h, ...x])} />
          </div>
          <div className="show-head dim small" aria-hidden="true">
            <span>Data</span>
            <span>Ora</span>
            <span>Sala</span>
            <span>Locația / orașul</span>
            <span />
            <span />
          </div>
          {f.shows.map((s, i) => (
            <ShowRow key={i} s={s} halls={halls} minDate={today()} onChange={(p) => updShow(i, p)} onRemove={f.shows.length > 1 ? () => set({ shows: f.shows.filter((_, j) => j !== i) }) : null} />
          ))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ shows: [...f.shows, { ...emptyShow(), hallId: f.shows.at(-1)?.hallId || '', seated: f.shows.at(-1)?.seated || false, venueName: f.shows.at(-1)?.venueName || '', city: f.shows.at(-1)?.city || '' }] })}>
            <Plus size={14} /> Reprezentație
          </button>
          <p className="dim small">Dacă alegi o sală din bibliotecă (de exemplu Sala Polivalentă Craiova), planul ei e deja desenat: după creare îți rămâne doar să pictezi categoriile, în „Hărți de locuri”.</p>
        </section>

        <section className="form-card admin-form">
          <h2 className="h4 with-icon">
            <Repeat size={18} /> Schimbul de dată
          </h2>
          <Check checked={f.exchange.enabled} onChange={(v) => set({ exchange: { ...f.exchange, enabled: v } })}>
            Cumpărătorii își pot muta biletul pe altă reprezentație din turneu (aceeași categorie, dacă mai sunt locuri)
          </Check>
          {f.exchange.enabled && (
            <div className="form-grid">
              <Field label="Taxa de schimb (RON)" hint="Plus diferența de preț, dacă noua dată e mai scumpă">
                <input type="number" min="0" value={f.exchange.fee} onChange={(e) => set({ exchange: { ...f.exchange, fee: e.target.value } })} />
              </Field>
              <Field label="Cel târziu cu (ore înainte)">
                <input type="number" min="0" value={f.exchange.untilHours} onChange={(e) => set({ exchange: { ...f.exchange, untilHours: e.target.value } })} />
              </Field>
            </div>
          )}
          <Check checked={f.marketplace} onChange={(v) => set({ marketplace: v })}>
            Listat și în catalogul NIBIRU
          </Check>
          <Check checked={f.installments} onChange={(v) => set({ installments: v })}>
            Plata în rate
          </Check>
          <Check checked={f.publish} onChange={(v) => set({ publish: v })}>
            Publică acum (altfel reprezentațiile rămân ciorne)
          </Check>
        </section>

        {err && <p className="form-error">{err}</p>}
        <button className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? 'Se creează…' : `Creează turneul (${f.shows.length} ${f.shows.length === 1 ? 'reprezentație' : 'reprezentații'})`}
        </button>
      </form>
    </div>
  );
}
