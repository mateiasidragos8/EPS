import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Users, Lock, Copy, CheckCircle2, Sparkles, Accessibility, ArrowRight, CircleDashed } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Loader, Field, Check, Chip } from '../../components/ui.jsx';
import { money } from '../../lib/format.js';

const ACC = [['any', 'Oricare'], ['none', 'Am unde sta'], ['camping', 'Glamping'], ['hostel', 'Hostel'], ['hotel3', 'Hotel 3★'], ['hotel4', 'Hotel 4★'], ['apartment', 'Apartament']];
const TR = [['any', 'Oricum'], ['train', 'Tren'], ['bus', 'Autocar'], ['car', 'Mașină'], ['plane', 'Avion']];

function SquadList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const mine = useApi(user ? '/squads' : null);
  const fest = useApi('/events?category=festival,seated');
  const [form, setForm] = useState({ name: '', eventSlug: '' });
  const [error, setError] = useState(null);
  const create = async (e) => {
    e.preventDefault();
    try {
      const s = await api('/squads', { method: 'POST', body: form });
      navigate(`/squad/${s.code}`);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Squad Mode</span>
          <h1 className="display-lg">
            Toată gașca. <span className="grad-text">Zero stres.</span>
          </h1>
          <p className="lead">Fiecare își spune în privat bugetul și preferințele. Găsim varianta care merge pentru toți, iar fiecare plătește doar partea lui. Nimeni nu mai avansează mii de lei și nu mai alergă după prieteni.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container two-col">
          <div className="form-card">
            <h2 className="h3">Creează un grup</h2>
            {!user ? (
              <Link to="/auth?next=/squad" className="btn btn-primary">
                Intră în cont
              </Link>
            ) : (
              <form className="form-grid" onSubmit={create}>
                <Field label="Numele grupului" className="span-2">
                  <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Gașca de la Galaxia" />
                </Field>
                <Field label="Evenimentul" className="span-2">
                  <select value={form.eventSlug} onChange={(e) => setForm((f) => ({ ...f, eventSlug: e.target.value }))} required>
                    <option value="">Alege…</option>
                    {fest.data?.items.map((e) => (
                      <option key={e.slug} value={e.slug}>
                        {e.title}
                        {e.category === 'seated' ? ' (locuri numerotate)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                {error && <p className="form-error span-2">{error}</p>}
                <button className="btn btn-primary btn-lg span-2" disabled={!form.eventSlug}>
                  Creează și invită prietenii
                </button>
              </form>
            )}
          </div>
          <div>
            <div className="how-grid cols-1">
              {[
                [Users, 'Invită', 'Trimite linkul în grupul de WhatsApp.'],
                [Lock, 'Preferințe private', 'Bugetul tău nu îl vede nimeni, nici organizatorul grupului.'],
                [Sparkles, 'Plan optim', 'Aceeași cazare pentru toți, fiecare cu abonamentul și transportul care îi încap în buget.'],
                [CheckCircle2, 'Plătește fiecare', 'Locurile sunt ținute 30 de minute cât plătește fiecare.'],
              ].map(([I, t, d], i) => (
                <div key={t} className="how-step">
                  <span className="how-n">{i + 1}</span>
                  <I size={20} />
                  <strong>{t}</strong>
                  <span className="muted small">{d}</span>
                </div>
              ))}
            </div>
            {mine.data?.length > 0 && (
              <div className="glass-card" style={{ marginTop: 16 }}>
                <h3 className="h4">Grupurile mele</h3>
                {mine.data.map((s) => (
                  <Link key={s.id} to={`/squad/${s.code}`} className="row-between list-link">
                    <span>
                      <strong>{s.name}</strong> <span className="dim small">· {s.event}</span>
                    </span>
                    <span className="tag">{s.members.length} membri</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function SeatPreview({ seats }) {
  const map = useApi('/seatmap');
  if (!map.data) return null;
  const mine = new Map(seats.map((s) => [s.id, s]));
  return (
    <div className="seatmap">
      <div className="stage-label">SCENA</div>
      {map.data.rows.map((row) => (
        <div key={row[0].row} className="seat-row">
          <span className="seat-row-label">{row[0].row}</span>
          {row.map((s) => {
            const m = mine.get(s.id);
            return <span key={s.id} className={`seat ${m ? 'is-mine' : s.taken ? 'is-taken' : ''} ${s.accessible ? 'is-acc' : ''}`} title={m ? `${m.name} · ${s.id} · ${s.price} RON` : `${s.id} · ${s.price} RON`} />;
          })}
        </div>
      ))}
    </div>
  );
}

function SquadRoom({ code }) {
  const { user } = useAuth();
  const { data: s, loading, error, setData, reload } = useApi(user ? `/squads/${code}` : null);
  const [prefs, setPrefs] = useState(null);
  const [msg, setMsg] = useState(null);
  const [copied, setCopied] = useState(false);
  const opts = useApi('/packages/options');

  useEffect(() => {
    if (s && !prefs) setPrefs(s.myPrefs || { budget: s.seated ? 120 : 1500, tier: 'any', accommodation: 'any', origin: 'bucuresti', transport: 'any', accessible: false, maxSeatPrice: 120 });
  }, [s, prefs]);

  if (!user)
    return (
      <div className="page container">
        <div className="empty-state" style={{ marginTop: 100 }}>
          <h1 className="h3">Ai fost invitat într-un grup</h1>
          <Link to={`/auth?next=/squad/${code}`} className="btn btn-primary">
            Intră în cont ca să te alături
          </Link>
        </div>
      </div>
    );
  if (loading || !s) return error ? <div className="page container"><p className="form-error">{error.message}</p></div> : <Loader />;
  const member = s.members.find((m) => m.me);
  const run = async (fn) => {
    setMsg(null);
    try {
      setData(await fn());
    } catch (e) {
      setMsg(e.message);
    }
  };
  const myPart = s.plan?.members.find((p) => p.total != null && s.members.find((m) => m.me && m.id === p.memberId));
  const invite = `${window.location.origin}/squad/${s.code}`;

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Squad · {s.event}</span>
          <h1 className="display-md">{s.name}</h1>
          <div className="invite">
            <code>{invite}</code>
            <button
              className="btn btn-glass btn-sm"
              onClick={() => {
                navigator.clipboard?.writeText(invite);
                setCopied(true);
              }}
            >
              <Copy size={15} /> {copied ? 'Copiat' : 'Copiază linkul'}
            </button>
          </div>
        </div>
      </section>
      <section className="section-tight">
        <div className="container squad-layout">
          <div className="squad-main">
            {!member ? (
              <div className="form-card">
                <h2 className="h3">Intră în grup</h2>
                <button className="btn btn-primary btn-lg" onClick={() => run(() => api(`/squads/${code}/join`, { method: 'POST' }))}>
                  Mă alătur
                </button>
              </div>
            ) : (
              prefs && (
                <form
                  className="form-card"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => api(`/squads/${code}/prefs`, { method: 'PUT', body: prefs }));
                  }}
                >
                  <h2 className="h3 with-icon">
                    <Lock size={20} /> Preferințele mele (private)
                  </h2>
                  <div className="form-grid">
                    <Field label={s.seated ? 'Cât dau maxim pe loc (RON)' : 'Bugetul meu total (RON)'}>
                      <input type="number" min="50" value={s.seated ? prefs.maxSeatPrice : prefs.budget} onChange={(e) => setPrefs((p) => (s.seated ? { ...p, maxSeatPrice: Number(e.target.value), budget: Number(e.target.value) } : { ...p, budget: Number(e.target.value) }))} />
                    </Field>
                    {!s.seated && (
                      <Field label="Plec din">
                        <select value={prefs.origin} onChange={(e) => setPrefs((p) => ({ ...p, origin: e.target.value }))}>
                          {opts.data?.origins.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                  </div>
                  {!s.seated && (
                    <>
                      <span className="field-label">Abonament</span>
                      <div className="chips-scroll">
                        {[['any', 'Oricare'], ['general', 'General'], ['vip', 'VIP']].map(([v, l]) => (
                          <Chip key={v} active={prefs.tier === v} onClick={() => setPrefs((p) => ({ ...p, tier: v }))}>
                            {l}
                          </Chip>
                        ))}
                      </div>
                      <span className="field-label">Cazare</span>
                      <div className="chips-scroll wrap">
                        {ACC.map(([v, l]) => (
                          <Chip key={v} active={prefs.accommodation === v} onClick={() => setPrefs((p) => ({ ...p, accommodation: v }))}>
                            {l}
                          </Chip>
                        ))}
                      </div>
                      <span className="field-label">Transport</span>
                      <div className="chips-scroll wrap">
                        {TR.map(([v, l]) => (
                          <Chip key={v} active={prefs.transport === v} onClick={() => setPrefs((p) => ({ ...p, transport: v }))}>
                            {l}
                          </Chip>
                        ))}
                      </div>
                    </>
                  )}
                  <Check checked={prefs.accessible} onChange={(v) => setPrefs((p) => ({ ...p, accessible: v }))}>
                    <span className="with-icon">
                      <Accessibility size={15} /> Am nevoie de loc / acces adaptat
                    </span>
                  </Check>
                  <button className="btn btn-primary">{s.myPrefs ? 'Actualizează' : 'Salvează preferințele'}</button>
                </form>
              )
            )}

            {s.plan && (
              <div className={`plan-card ${s.plan.feasible ? '' : 'is-bad'}`}>
                <span className="eyebrow">
                  <Sparkles size={14} /> Planul grupului
                </span>
                <p className="lead">{s.plan.explain}</p>
                {myPart && (
                  <div className="my-part">
                    <h3 className="h4">Partea ta</h3>
                    {myPart.seat ? (
                      <div className="sum-line">
                        <span>Locul {myPart.seat}</span>
                        <strong>{money(myPart.total)}</strong>
                      </div>
                    ) : (
                      <>
                        <div className="sum-line">
                          <span>{myPart.tier?.name}</span>
                          <span>{money(myPart.tier?.price)}</span>
                        </div>
                        <div className="sum-line">
                          <span>
                            {myPart.transport?.label} din {myPart.transport?.from}
                          </span>
                          <span>{money(myPart.transport?.price)}</span>
                        </div>
                        {myPart.accommodation > 0 && (
                          <div className="sum-line">
                            <span>Cazare (cota ta)</span>
                            <span>{money(myPart.accommodation)}</span>
                          </div>
                        )}
                        <div className="sum-total">
                          <span>Total</span>
                          <strong className="h3">{money(myPart.total)}</strong>
                        </div>
                        <p className="dim small">Îți mai rămân {money(myPart.underBudgetBy)} din buget.</p>
                      </>
                    )}
                    {member && !member.paid ? (
                      <button className="btn btn-primary btn-lg btn-block" onClick={() => run(async () => (await api(`/squads/${code}/pay`, { method: 'POST' })).squad)}>
                        Plătesc partea mea <ArrowRight size={18} />
                      </button>
                    ) : (
                      <p className="ok-line">
                        <CheckCircle2 size={18} /> Ai plătit.
                      </p>
                    )}
                  </div>
                )}
                {s.seats && <SeatPreview seats={s.seats} />}
              </div>
            )}
            {msg && <p className="form-error">{msg}</p>}
          </div>

          <aside className="squad-side">
            <div className="side-card">
              <h3 className="h4">Membri ({s.members.length}/10)</h3>
              {s.members.map((m) => (
                <div key={m.id} className="member-row">
                  <span className="avatar sm">{m.name[0]}</span>
                  <span>
                    {m.name} {m.me && <span className="dim small">(tu)</span>}
                  </span>
                  <span className={`tag ${m.paid ? 'is-ok' : ''}`}>{m.paid ? 'Plătit' : m.prefsSubmitted ? 'Gata' : <><CircleDashed size={12} /> Așteaptă</>}</span>
                </div>
              ))}
              {s.isOwner && (
                <button className="btn btn-primary btn-block" onClick={() => run(() => api(`/squads/${code}/plan`, { method: 'POST' }))}>
                  <Sparkles size={16} /> Generează planul optim
                </button>
              )}
              {s.holdUntil && <p className="dim small">Locurile sunt ținute până la {new Date(s.holdUntil).toLocaleTimeString('ro-RO')}.</p>}
              <button className="linklike" onClick={reload}>
                Reîmprospătează
              </button>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}

export default function Squad() {
  const { code } = useParams();
  return code ? <SquadRoom code={code.toUpperCase()} /> : <SquadList />;
}
