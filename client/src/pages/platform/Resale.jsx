import { useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { ShieldCheck, Repeat, BadgeCheck, ListOrdered, Clock } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Poster from '../../components/Poster.jsx';
import { Loader, Chip } from '../../components/ui.jsx';
import { money } from '../../lib/format.js';

export default function Resale() {
  const [params, setParams] = useSearchParams();
  const event = params.get('event') || '';
  const { data, loading, reload } = useApi(`/resale${event ? `?event=${event}` : ''}`);
  const all = useApi('/resale');
  const { user } = useAuth();
  const mine = useApi(user ? '/me/waitlist' : null);
  const navigate = useNavigate();
  const [msg, setMsg] = useState(null);

  const events = [...new Map((all.data || []).map((l) => [l.eventSlug, l.title])).entries()];

  const buy = async (l) => {
    if (!user) return navigate(`/auth?next=/revanzare?event=${l.eventSlug}`);
    setMsg(null);
    try {
      const r = await api(`/resale/${l.id}/buy`, { method: 'POST' });
      navigate(`/comanda/${r.orderId}`);
    } catch (e) {
      setMsg(e.message);
      reload();
    }
  };

  const leave = async (id) => {
    await api(`/waitlist/${id}`, { method: 'DELETE' });
    mine.reload();
  };

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Revânzare oficială</span>
          <h1 className="display-lg">
            Preț corect. <span className="grad-text">Bilet garantat.</span>
          </h1>
          <p className="lead">Biletele se revând doar aici, la cel mult valoarea nominală + 10%. Biletul vechi se anulează automat și se emite unul nou, pe numele tău — fără țepe, fără speculă.</p>
          <div className="trust-row">
            <span>
              <ShieldCheck size={16} /> Plafon +10%
            </span>
            <span>
              <Repeat size={16} /> Cod nou la transfer
            </span>
            <span>
              <BadgeCheck size={16} /> Validat la intrare
            </span>
          </div>
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          {events.length > 0 && (
            <div className="chips-scroll" style={{ marginBottom: 20 }}>
              <Chip active={!event} onClick={() => setParams({})}>
                Toate
              </Chip>
              {events.map(([slug, title]) => (
                <Chip key={slug} active={event === slug} onClick={() => setParams({ event: slug })}>
                  {title}
                </Chip>
              ))}
            </div>
          )}
          {msg && <p className="form-error">{msg}</p>}
          {loading ? (
            <Loader />
          ) : !data.length ? (
            <div className="empty-state">
              <h3 className="h4">Niciun bilet la revânzare acum</h3>
              <p className="muted">Intră pe lista de așteptare de pe pagina evenimentului: când cineva revinde, următorul din listă cumpără automat.</p>
              {event && (
                <Link to={`/event/${event}#bilete`} className="btn btn-primary">
                  Lista de așteptare
                </Link>
              )}
            </div>
          ) : (
            <div className="resale-grid">
              {data.map((l) => {
                const reserved = l.reservedUntil && new Date(l.reservedUntil) > new Date();
                return (
                  <div key={l.id} className="resale-card">
                    <Poster palette={['#ff3c38', '#ff8c42', '#1b1b3a']} seed={l.eventSlug} className="resale-art" horizon={false} />
                    <div className="resale-body">
                      <strong>{l.title}</strong>
                      <span className="muted small">{l.tierName}</span>
                      <div className="resale-price">
                        <strong className="h3">{money(l.price)}</strong>
                        <span className="dim small">
                          nominal {money(l.faceValue)} · maxim {money(l.cap)}
                        </span>
                      </div>
                      <span className="dim small">Vândut de {l.seller}</span>
                      {reserved ? (
                        <span className="tag with-icon">
                          <Clock size={13} /> Rezervat pentru lista de așteptare
                        </span>
                      ) : (
                        <button className="btn btn-primary btn-block" onClick={() => buy(l)}>
                          Cumpără
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="section-tight">
        <div className="container two-col">
          <div className="glass-card">
            <h3 className="h4">Vrei să-ți vinzi biletul?</h3>
            <p className="muted small">Din contul tău, la „Biletele mele”, apasă „Revinde”. Alegi prețul (maxim +10%), iar dacă e cineva pe lista de așteptare, biletul se vinde imediat.</p>
            <Link to="/profil" className="btn btn-glass">
              Biletele mele
            </Link>
          </div>
          <div className="glass-card">
            <h3 className="h4 with-icon">
              <ListOrdered size={18} /> Listele mele de așteptare
            </h3>
            {!user ? (
              <p className="muted small">Intră în cont ca să vezi listele de așteptare.</p>
            ) : !mine.data?.length ? (
              <p className="muted small">Nu ești pe nicio listă. Pe pagina unui eveniment sold-out poți intra cu un tap.</p>
            ) : (
              <ul className="wl-list">
                {mine.data.map((w) => (
                  <li key={w.id}>
                    <span>
                      <strong>{w.eventSlug}</strong> · {w.tierId}
                      <span className="dim small">
                        {' '}
                        · max {money(w.maxPrice)} · {w.autoBuy ? 'cumpărare automată' : 'notificare'}
                      </span>
                    </span>
                    <span className={`tag ${w.status === 'fulfilled' ? 'is-ok' : ''}`}>{w.status === 'waiting' ? `#${w.position} în listă` : w.status === 'fulfilled' ? 'Cumpărat ✓' : w.status === 'offered' ? 'Rezervat pentru tine!' : w.status}</span>
                    {w.status === 'waiting' && (
                      <button className="linklike" onClick={() => leave(w.id)}>
                        Ieși
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
