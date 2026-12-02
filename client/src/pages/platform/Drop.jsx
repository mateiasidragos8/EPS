import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, Dices, Lock, ShieldCheck, Ticket, Timer, Users, RefreshCcw } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Poster from '../../components/Poster.jsx';
import { Countdown, Loader, ErrorState, Stepper, Field } from '../../components/ui.jsx';
import { money, num } from '../../lib/format.js';

const fmtWait = (s) => (s == null ? '—' : s < 60 ? 'sub un minut' : s < 3600 ? `~${Math.round(s / 60)} min` : `~${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}min`);
const AUDIENCE = { general: 'Vânzare generală', presale: 'Presale (doar înscriși)', community: 'Community early access' };

export default function Drop() {
  const { id } = useParams();
  const { user } = useAuth();
  const drop = useApi(`/drops/${id}`);
  // tokenul stă DOAR în memorie: la refresh se pierde → poziția se re-trage la sorți (în spatele celei actuale)
  const [token, setToken] = useState(null);
  const [st, setSt] = useState(null);
  const [startPos, setStartPos] = useState(null);
  const [redraw, setRedraw] = useState(null);
  const [email, setEmail] = useState('');
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const timer = useRef();

  // avertizare la refresh / închidere cât timp ești în coadă
  useEffect(() => {
    if (!token || done) return undefined;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [token, done]);

  const poll = useCallback(
    async (tk) => {
      clearTimeout(timer.current);
      try {
        const s = await api(`/drops/${id}/status?token=${tk}`);
        setSt(s);
        if (s.pollMs) timer.current = setTimeout(() => poll(tk), s.pollMs * (0.85 + Math.random() * 0.3));
      } catch (e) {
        setError(e.message);
        setToken(null);
      }
    },
    [id]
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  // countdown local pentru fereastra de cumpărare
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { email: user ? undefined : email, token };
      // la o cădere de conexiune (rafala de la start), mai încercăm o dată înainte să afișăm eroarea
      const s = await api(`/drops/${id}/join`, { method: 'POST', body }).catch(async (e) => {
        if (e.status !== 0) throw e;
        await new Promise((r) => setTimeout(r, 800 + Math.random() * 700));
        return api(`/drops/${id}/join`, { method: 'POST', body });
      });
      setToken(s.token);
      setSt(s);
      if (s.event === 'redrawn') setRedraw({ from: s.previousPosition, to: s.position });
      if (s.position && !startPos) setStartPos(s.position);
      poll(s.token);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const register = async () => {
    setBusy(true);
    try {
      await api(`/drops/${id}/register`, { method: 'POST' });
      drop.reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const hold = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api(`/drops/${id}/hold`, { method: 'POST', body: { token, qty } });
      setSt(r.status);
      if (r.partial) setError(`Mai erau doar ${r.held} bilete — ți le-am rezervat.`);
    } catch (e) {
      setError(e.message);
      if (e.fields?.soldOut) poll(token);
    } finally {
      setBusy(false);
    }
  };

  const purchase = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api(`/drops/${id}/purchase`, { method: 'POST', body: { token } });
      setDone(r);
      clearTimeout(timer.current);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (drop.loading) return <Loader />;
  if (drop.error)
    return (
      <div className="page container">
        <ErrorState error={drop.error}>
          <Link to="/presale" className="btn btn-primary">
            Toate vânzările
          </Link>
        </ErrorState>
      </div>
    );
  const d = drop.data;
  const phase = st?.phase || d.phase;
  const remaining = st?.expiresAt ? Math.max(0, Math.round((st.expiresAt - now) / 1000)) : 0;
  const progress = st?.position && startPos ? Math.max(4, Math.min(100, 100 - (st.position / startPos) * 100)) : 4;

  return (
    <div className="page drop-page">
      <section className="drop-hero">
        <Poster palette={d.palette} seed={d.id} className="event-hero-bg" />
        <div className="container drop-hero-inner">
          <span className="glass-chip">{AUDIENCE[d.audience]}</span>
          <h1 className="display-lg">{d.title}</h1>
          <div className="event-facts">
            <span>
              <Ticket size={18} /> {money(d.price)} / bilet
            </span>
            <span>
              <Users size={18} /> max. {d.maxPerUser} / persoană
            </span>
            <span>
              <Timer size={18} /> {Math.round(d.windowMs / 60000)} min să cumperi
            </span>
          </div>
        </div>
      </section>

      <div className="container drop-layout">
        <div className="drop-main">
          {done ? (
            <div className="queue-card is-success">
              <CheckCircle2 size={44} />
              <h2 className="h2">Gata! Ai {done.qty} {done.qty === 1 ? 'bilet' : 'bilete'}.</h2>
              <p className="muted">Comanda {done.number}. Biletele au QR dinamic și apar în cont cu 48h înainte de eveniment.</p>
              <div className="btn-row center">
                <Link to={`/comanda/${done.orderId}`} className="btn btn-primary">
                  Vezi comanda
                </Link>
                {user && (
                  <Link to="/profil" className="btn btn-glass">
                    Biletele mele
                  </Link>
                )}
              </div>
            </div>
          ) : !token || !st ? (
            <div className="queue-card">
              {phase === 'registration' ? (
                <>
                  <span className="queue-icon">
                    <Lock size={28} />
                  </span>
                  <h2 className="h3">Înscrierile pentru presale sunt deschise</h2>
                  <p className="muted">Doar cei înscriși pot intra în coadă. La deschidere, ordinea se trage la sorți — nu contează cine se înscrie primul.</p>
                  <div className="cd-wrap">
                    <span className="dim small">Coada se deschide în</span>
                    <Countdown to={d.waitingRoomAt} />
                  </div>
                  {d.registered ? (
                    <p className="ok-line">
                      <CheckCircle2 size={18} /> Ești înscris. Te anunțăm când se deschide coada.
                    </p>
                  ) : user ? (
                    <button className="btn btn-primary btn-lg" onClick={register} disabled={busy}>
                      Înscrie-te la presale
                    </button>
                  ) : (
                    <Link to={`/auth?next=/drop/${id}`} className="btn btn-primary btn-lg">
                      Intră în cont ca să te înscrii
                    </Link>
                  )}
                </>
              ) : phase === 'scheduled' ? (
                <>
                  <h2 className="h3">Sala de așteptare se deschide în curând</h2>
                  <Countdown to={d.waitingRoomAt} />
                </>
              ) : phase === 'soldout' || phase === 'closed' ? (
                <SoldOut d={d} />
              ) : (
                <>
                  <span className="queue-icon">
                    <Dices size={28} />
                  </span>
                  <h2 className="h3">{phase === 'waiting' ? 'Sala de așteptare e deschisă' : 'Vânzarea a început'}</h2>
                  <p className="muted">
                    {phase === 'waiting'
                      ? 'Toți cei din sala de așteptare primesc o poziție trasă la sorți. Nu contează dacă intri acum sau cu un minut înainte de start — boții care apasă la milisecundă nu câștigă nimic.'
                      : 'Cine intră acum e așezat după cei din sala de așteptare, în ordine aleatoare pe fiecare secundă.'}
                  </p>
                  {phase === 'waiting' && (
                    <div className="cd-wrap">
                      <span className="dim small">Vânzarea pornește în</span>
                      <Countdown to={d.opensAt} />
                    </div>
                  )}
                  {d.eligibility && !d.eligibility.ok ? (
                    <div className="notice">
                      <Lock size={18} />
                      <p>
                        {d.eligibility.reason} {!user && <Link to={`/auth?next=/drop/${id}`}>Intră în cont</Link>}
                      </p>
                    </div>
                  ) : (
                    <>
                      {d.eligibility?.reasons && <p className="ok-line">Ai acces: {d.eligibility.reasons.join(', ')}.</p>}
                      {!user && (
                        <Field label="Email pentru bilete">
                          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@exemplu.ro" />
                        </Field>
                      )}
                      <button className="btn btn-primary btn-lg btn-block" onClick={join} disabled={busy || (!user && !email)}>
                        Intră în coadă
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          ) : st.state === 'waiting' ? (
            <div className="queue-card">
              {redraw && (
                <div className="notice is-warn">
                  <RefreshCcw size={18} />
                  <p>
                    Ai ieșit și ai reintrat, așa că poziția a fost re-trasă la sorți: <b>#{num(redraw.from)}</b> → <b>#{num(redraw.to)}</b>.
                  </p>
                </div>
              )}
              <span className="dim small upper">{phase === 'waiting' ? 'Poziție trasă la sorți (provizorie)' : 'Poziția ta în coadă'}</span>
              <div className="queue-pos">
                <span>#</span>
                {num(st.position)}
              </div>
              <p className="muted">
                din {num(st.total)} în coadă · {num(st.available)} bilete disponibile
              </p>
              <div className="queue-bar">
                <i style={{ width: `${progress}%` }} />
              </div>
              <div className="queue-stats">
                <div>
                  <Clock size={18} />
                  <span>
                    <strong>{fmtWait(st.estimatedWaitSec)}</strong>
                    <span className="dim small">timp estimat</span>
                  </span>
                </div>
                <div>
                  <Users size={18} />
                  <span>
                    <strong>{d.admission === 'rolling' ? `${num(d.batchSize)} simultan` : `${num(d.batchSize)} / val`}</strong>
                    <span className="dim small">{d.admission === 'rolling' ? 'intră continuu' : 'intră pe rând'}</span>
                  </span>
                </div>
                <div className={`chance is-${st.chance}`}>
                  <Ticket size={18} />
                  <span>
                    <strong>Șanse {st.chance}</strong>
                    <span className="dim small">să prinzi bilet</span>
                  </span>
                </div>
              </div>
              <div className="notice is-warn">
                <AlertTriangle size={18} />
                <p>
                  <b>Nu da refresh și nu deschide alt tab.</b> Dacă ieși din pagină, poziția se re-trage la sorți, dar doar în spatele locului tău actual — poți pica mult mai târziu, niciodată mai
                  devreme.
                </p>
              </div>
            </div>
          ) : st.state === 'admitted' ? (
            <div className="queue-card is-turn">
              <span className="queue-icon is-go">
                <CheckCircle2 size={28} />
              </span>
              <h2 className="h2">E rândul tău!</h2>
              <div className={`turn-timer ${remaining < 120 ? 'is-low' : ''}`}>
                <Timer size={20} /> {String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}
              </div>
              <p className="muted">Ai {Math.round(d.windowMs / 60000)} minute să cumperi. După aceea ești scos din coadă, iar biletele rezervate revin în stoc pentru următorul din coadă.</p>
              {!st.held ? (
                <div className="turn-step">
                  <div className="row-between">
                    <span>Câte bilete? (max. {st.maxPerUser - st.bought})</span>
                    <Stepper value={qty} onChange={setQty} max={st.maxPerUser - st.bought} label="Bilete" />
                  </div>
                  <button className="btn btn-primary btn-lg btn-block" onClick={hold} disabled={busy || remaining === 0}>
                    Rezervă {qty} × {money(d.price)}
                  </button>
                </div>
              ) : (
                <div className="turn-step">
                  <div className="row-between">
                    <span>
                      {st.held} × {d.tierName}
                    </span>
                    <strong className="h3">{money(st.held * d.price)}</strong>
                  </div>
                  <p className="dim small with-icon">
                    <ShieldCheck size={14} /> Plată demo — în producție, procesatorul de plăți (BT iPay).
                  </p>
                  <button className="btn btn-primary btn-lg btn-block" onClick={purchase} disabled={busy || remaining === 0}>
                    Plătește {money(st.held * d.price)}
                  </button>
                </div>
              )}
            </div>
          ) : st.state === 'expired' ? (
            <div className="queue-card">
              <span className="queue-icon">
                <Timer size={28} />
              </span>
              <h2 className="h3">Timpul a expirat</h2>
              <p className="muted">Fereastra de cumpărare s-a închis și biletele au revenit în stoc. Poți reintra în coadă, la final.</p>
              <button className="btn btn-primary" onClick={() => { setToken(null); setSt(null); }}>
                Reintră în coadă
              </button>
            </div>
          ) : (
            <SoldOut d={d} />
          )}
          {error && <p className="form-error">{error}</p>}
        </div>

        <aside className="drop-side">
          <div className="side-card">
            <h3 className="h4">Cum funcționează coada</h3>
            <ol className="steps small">
              <li>Intri în sala de așteptare înainte de start.</li>
              <li>La start, ordinea se trage la sorți — nu contează cine a venit primul.</li>
              <li>
                {d.admission === 'rolling'
                  ? `Până la ${num(d.batchSize)} oameni cumpără în același timp; când unul termină, intră imediat următorul.`
                  : `Intrați în valuri de câte ${num(d.batchSize)}.`}{' '}
                Fiecare are {Math.round(d.windowMs / 60000)} minute să cumpere.
              </li>
              <li>Refresh = re-tragere în spatele poziției tale. Nu ai nimic de câștigat.</li>
              <li>Dacă se epuizează, intri automat pe lista de așteptare a revânzării oficiale.</li>
            </ol>
          </div>
          <div className="side-card">
            <div className="row-between">
              <span className="muted">Vândute</span>
              <strong>
                {num(d.sold)} / {num(d.stock)}
              </strong>
            </div>
            <div className="queue-bar">
              <i style={{ width: `${(d.sold / d.stock) * 100}%` }} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function SoldOut({ d }) {
  return (
    <>
      <span className="queue-icon">
        <Ticket size={28} />
      </span>
      <h2 className="h3">Biletele s-au epuizat</h2>
      <p className="muted">Dacă cineva revinde, următorul de pe lista de așteptare cumpără automat, la preț corect (maxim valoarea nominală + 10%).</p>
      <div className="btn-row">
        <Link to={`/event/${d.eventSlug}#bilete`} className="btn btn-primary">
          Intră pe lista de așteptare
        </Link>
        <Link to={`/revanzare?event=${d.eventSlug}`} className="btn btn-glass">
          Revânzare oficială
        </Link>
      </div>
    </>
  );
}
