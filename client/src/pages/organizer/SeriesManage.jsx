// Gestionarea unui turneu / serii: reprezentațiile (vânzări pe fiecare), reprezentație nouă, texte comune,
// regula de schimb al datei, publicarea ciornelor.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Plus, Armchair, Route, Repeat, Send } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field, Check, Loader } from '../../components/ui.jsx';
import { Meter } from '../../components/charts.jsx';
import { moneyRON as money, num, dateChip } from '../../lib/format.js';
import { ShowRow, NewHall, emptyShow } from './SeriesForm.jsx';

const today = () => new Date().toISOString().slice(0, 10);
const STATUS = (p) => (p.cancelled ? ['Anulată', 'is-bad'] : p.postponed ? ['Amânată', 'is-warn'] : p.status === 'draft' ? ['Ciornă', ''] : ['În vânzare', 'is-ok']);

export default function SeriesManage() {
  const { org, slug } = useParams();
  const [params] = useSearchParams();
  const [s, setS] = useState(null);
  const [halls, setHalls] = useState([]);
  const [show, setShow] = useState(null);
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(params.get('skipped') ? `${params.get('skipped')} reprezentații nu au putut fi create (verifică data și locația) și au fost sărite.` : null);
  const load = useCallback(() => api(`/org/${org}/series/${slug}`).then((x) => {
    setS(x);
    setEdit((e) => e || { description: x.description || '', lineup: (x.lineup || []).join(', '), exchange: x.exchange, marketplace: x.marketplace });
  }).catch((e) => setMsg(e.message)), [org, slug]);
  useEffect(() => {
    load();
    api(`/org/${org}/halls`).then((r) => setHalls(r.halls)).catch(() => {});
  }, [load, org]);
  if (!s) return msg ? <div className="page container"><p className="form-error">{msg}</p></div> : <Loader />;

  const drafts = s.performances.filter((p) => p.status === 'draft');
  const addShow = async (e) => {
    e.preventDefault();
    setMsg(null);
    try {
      await api(`/org/${org}/series/${slug}/performances`, { method: 'POST', body: { ...show, time: show.time || s.time } });
      setShow(null);
      load();
    } catch (x) {
      setMsg(`${x.message} ${x.fields ? Object.values(x.fields).join(' · ') : ''}`);
    }
  };
  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      await api(`/org/${org}/series/${slug}`, { method: 'PUT', body: { ...edit, exchange: { ...edit.exchange, fee: Number(edit.exchange.fee), untilHours: Number(edit.exchange.untilHours) } } });
      setMsg('Salvat: textele s-au actualizat pe toate reprezentațiile.');
      load();
    } catch (x) {
      setMsg(x.message);
    }
  };
  const publishAll = async () => {
    for (const p of drafts) await api(`/org/${org}/events/${p.slug}`, { method: 'PUT', body: { status: 'published' } }).catch(() => {});
    setMsg(`${drafts.length} reprezentații publicate.`);
    load();
  };

  return (
    <div className="page">
      <div className="container org">
        <Link to={`/organizator?org=${org}&view=series`} className="link-arrow is-back">
          <ArrowLeft size={16} /> Turnee și serii
        </Link>
        <header className="org-head">
          <div>
            <span className="eyebrow with-icon">
              <Route size={14} /> Turneu · {num(s.totals.shows)} reprezentații · {num(s.totals.cities)} {s.totals.cities === 1 ? 'oraș' : 'orașe'}
            </span>
            <h1 className="display-md">{s.title}</h1>
            <span className="dim">
              {num(s.totals.sold)} / {num(s.totals.capacity)} bilete · {money(s.totals.gross)}
            </span>
          </div>
          <span className="row-actions">
            {drafts.length > 0 && (
              <button className="btn btn-primary" onClick={publishAll}>
                <Send size={16} /> Publică {drafts.length} {drafts.length === 1 ? 'ciornă' : 'ciorne'}
              </button>
            )}
            <a className="btn btn-glass" href={`/serie/${slug}?tenant=${org}`} target="_blank" rel="noreferrer">
              <ExternalLink size={16} /> Pagina turneului
            </a>
          </span>
        </header>
        {msg && <p className="notice small">{msg}</p>}

        <section className="org-events">
          {s.performances.map((p) => {
            const [label, cls] = STATUS(p);
            return (
              <article key={p.slug} className="org-event series-show">
                <div className="date-block">
                  <strong>{dateChip(p.start).day}</strong>
                  <span>{dateChip(p.start).month}</span>
                  <em>{p.time}</em>
                </div>
                <div className="org-event-main">
                  <div className="row-between">
                    <strong>
                      {p.city} · {p.venueName}
                    </strong>
                    <span className={`tag ${cls}`}>{label}</span>
                  </div>
                  <span className="dim small with-icon">
                    {p.seated ? (
                      <>
                        <Armchair size={13} /> locuri numerotate pe planul sălii
                      </>
                    ) : (
                      'bilete pe categorii'
                    )}
                  </span>
                  <div className="row-between small">
                    <span>
                      {num(p.sold)} / {num(p.capacity)} bilete
                    </span>
                    <strong>{money(p.gross)}</strong>
                  </div>
                  <Meter value={p.sold} max={p.capacity || 1} label={`Bilete vândute ${p.city} ${p.start}`} />
                </div>
                <div className="org-event-actions">
                  <Link to={`/organizator/eveniment/${org}/${p.slug}`} className="btn btn-glass btn-sm">
                    Gestionează
                  </Link>
                  {p.seated && (
                    <Link to={`/organizator?org=${org}&view=seatmaps`} className="btn btn-ghost btn-sm">
                      <Armchair size={14} /> Categoriile pe hartă
                    </Link>
                  )}
                  <a href={`/event/${p.slug}`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                    <ExternalLink size={14} /> Pagina
                  </a>
                </div>
              </article>
            );
          })}
        </section>

        <div className="mkt-two">
          <section className="form-card admin-form">
            <div className="row-between">
              <h2 className="h4">Reprezentație nouă</h2>
              <NewHall slug={org} onCreated={(h) => setHalls((x) => [h, ...x])} />
            </div>
            {show ? (
              <form onSubmit={addShow} className="dash-stack">
                <ShowRow s={show} halls={halls} minDate={today()} onChange={(p) => setShow((x) => ({ ...x, ...p }))} />
                <span className="row-actions">
                  <button className="btn btn-primary btn-sm">Adaugă</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShow(null)}>
                    Renunță
                  </button>
                </span>
              </form>
            ) : (
              <button type="button" className="btn btn-glass btn-sm" onClick={() => setShow(emptyShow())}>
                <Plus size={14} /> Adaugă o dată
              </button>
            )}
            <p className="dim small">Reprezentațiile din aceeași sală cu plan folosesc aceeași hartă: categoriile le pictezi o singură dată.</p>
          </section>

          {edit && (
            <form className="form-card admin-form" onSubmit={saveSettings}>
              <h2 className="h4">Comun pentru toate datele</h2>
              <Field label="Descriere">
                <textarea rows={3} value={edit.description} onChange={(e) => setEdit((x) => ({ ...x, description: e.target.value }))} />
              </Field>
              <Field label="Artiști / distribuție">
                <input value={edit.lineup} onChange={(e) => setEdit((x) => ({ ...x, lineup: e.target.value }))} />
              </Field>
              <h3 className="h5 with-icon">
                <Repeat size={15} /> Schimbul de dată
              </h3>
              <Check checked={edit.exchange.enabled} onChange={(v) => setEdit((x) => ({ ...x, exchange: { ...x.exchange, enabled: v } }))}>
                Permis (aceeași categorie, dacă mai sunt locuri)
              </Check>
              {edit.exchange.enabled && (
                <div className="form-grid">
                  <Field label="Taxă (RON)">
                    <input type="number" min="0" value={edit.exchange.fee} onChange={(e) => setEdit((x) => ({ ...x, exchange: { ...x.exchange, fee: e.target.value } }))} />
                  </Field>
                  <Field label="Până cu (ore înainte)">
                    <input type="number" min="0" value={edit.exchange.untilHours} onChange={(e) => setEdit((x) => ({ ...x, exchange: { ...x.exchange, untilHours: e.target.value } }))} />
                  </Field>
                </div>
              )}
              <Check checked={edit.marketplace} onChange={(v) => setEdit((x) => ({ ...x, marketplace: v }))}>
                Listat și în catalogul NIBIRU
              </Check>
              <button className="btn btn-primary btn-sm">Salvează</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

/** Lista turneelor în panou (secțiunea „Turnee”). */
export function OrgSeriesList({ slug }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    api(`/org/${slug}/series`).then(setList).catch(() => setList([]));
  }, [slug]);
  if (!list) return <Loader />;
  return (
    <section className="org-events">
      <div className="row-between">
        <h2 className="h3 with-icon">
          <Route size={20} /> Turnee și serii
        </h2>
        <Link to={`/organizator/serie/nou?org=${slug}`} className="btn btn-primary btn-sm">
          <Plus size={15} /> Turneu / serie nouă
        </Link>
      </div>
      {!list.length && <p className="dim">Încă niciun turneu. Un turneu înseamnă același spectacol în mai multe date și orașe, cu biletele setate o singură dată.</p>}
      {list.map((s) => (
        <article key={s.slug} className="org-event">
          <div className="org-event-main">
            <div className="row-between">
              <strong>{s.title}</strong>
              <span className="tag">
                {num(s.totals.shows)} date · {num(s.totals.cities)} {s.totals.cities === 1 ? 'oraș' : 'orașe'}
              </span>
            </div>
            <span className="dim small">{[...new Set(s.performances.map((p) => p.city))].join(' · ')}</span>
            <div className="row-between small">
              <span>
                {num(s.totals.sold)} / {num(s.totals.capacity)} bilete
              </span>
              <strong>{money(s.totals.gross)}</strong>
            </div>
            <Meter value={s.totals.sold} max={s.totals.capacity || 1} label={`Bilete vândute ${s.title}`} />
          </div>
          <div className="org-event-actions">
            <Link to={`/organizator/serie/${slug}/${s.slug}`} className="btn btn-glass btn-sm">
              Gestionează
            </Link>
          </div>
        </article>
      ))}
    </section>
  );
}
