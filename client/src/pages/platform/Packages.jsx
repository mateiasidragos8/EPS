import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Train, Bus, Car, Plane, BedDouble, Ticket, Percent, ArrowRight, Clock } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useCart } from '../../context/CartContext.jsx';
import Poster from '../../components/Poster.jsx';
import { Loader, Stepper, Chip } from '../../components/ui.jsx';
import { fmtRangeYear, money } from '../../lib/format.js';

const TICONS = { train: Train, bus: Bus, car: Car, plane: Plane };

export default function Packages() {
  const opts = useApi('/packages/options');
  const { add } = useCart();
  const navigate = useNavigate();
  const [p, setP] = useState({ festivalSlug: '', tierId: 'general', origin: 'bucuresti', transport: 'train', accommodation: 'hotel3', nights: 3, persons: 2 });
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState(null);
  const set = (k) => (v) => setP((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (opts.data && !p.festivalSlug) {
      const f = opts.data.festivals[0];
      const nights = Math.max(1, Math.round((new Date(f.end) - new Date(f.start)) / 86_400_000) + 1);
      setP((x) => ({ ...x, festivalSlug: f.slug, nights }));
    }
  }, [opts.data, p.festivalSlug]);

  const origin = opts.data?.origins.find((o) => o.id === p.origin);
  useEffect(() => {
    if (origin && !(p.transport in origin.transport)) setP((x) => ({ ...x, transport: Object.keys(origin.transport)[0] }));
  }, [origin, p.transport]);

  useEffect(() => {
    if (!p.festivalSlug) return;
    const t = setTimeout(() => {
      api('/packages/quote', { method: 'POST', body: p })
        .then((q) => {
          setQuote(q);
          setError(null);
        })
        .catch((e) => {
          setQuote(null);
          setError(e.message);
        });
    }, 150);
    return () => clearTimeout(t);
  }, [p]);

  if (opts.loading || !opts.data) return <Loader />;
  const fest = opts.data.festivals.find((f) => f.slug === p.festivalSlug);

  const addToCart = (go) => {
    add({ type: 'package', ...p, title: `Journey · ${quote.festival}`, tierName: `${quote.origin} · ${quote.transport.label} · ${quote.accommodation.label}`, total: quote.total, unitPrice: quote.perPerson, start: quote.start, end: quote.end, palette: fest?.palette }, { open: !go });
    if (go) navigate('/checkout');
  };

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Pachete Journey</span>
          <h1 className="display-lg">
            Din orașul tău, <span className="grad-text">direct în festival.</span>
          </h1>
          <p className="lead">Bilet + transport dus-întors + cazare, într-o singură plată (și în rate). Cu 5% mai ieftin decât separat.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container pkg-layout">
          <div className="pkg-builder">
            <div className="pkg-step">
              <span className="step-label">
                <span className="step-num">1</span> <strong>Festival</strong>
              </span>
              <div className="pkg-fests">
                {opts.data.festivals.map((f) => (
                  <button key={f.slug} type="button" className={`pkg-fest ${p.festivalSlug === f.slug ? 'is-on' : ''}`} onClick={() => setP((x) => ({ ...x, festivalSlug: f.slug, nights: Math.max(1, Math.round((new Date(f.end) - new Date(f.start)) / 86_400_000) + 1) }))}>
                    <Poster palette={f.palette} seed={f.slug} horizon={false} />
                    <span>
                      <strong>{f.title.replace(/ 2027$/, '')}</strong>
                      <small>{fmtRangeYear(f.start, f.end)}</small>
                    </span>
                  </button>
                ))}
              </div>
              {fest && (
                <div className="chips-scroll">
                  {fest.tiers.map((t) => (
                    <Chip key={t.id} active={p.tierId === t.id} onClick={() => set('tierId')(t.id)}>
                      {t.name} · {money(t.price)}
                    </Chip>
                  ))}
                </div>
              )}
            </div>

            <div className="pkg-step">
              <span className="step-label">
                <span className="step-num">2</span> <strong>De unde pleci</strong>
              </span>
              <div className="chips-scroll wrap">
                {opts.data.origins.map((o) => (
                  <Chip key={o.id} active={p.origin === o.id} onClick={() => set('origin')(o.id)}>
                    {o.name}
                  </Chip>
                ))}
              </div>
              <div className="ticket-toggle cols-4">
                {Object.entries(origin.transport).map(([k, price]) => {
                  const I = TICONS[k];
                  return (
                    <button key={k} type="button" className={p.transport === k ? 'is-on' : ''} onClick={() => set('transport')(k)}>
                      <I size={18} />
                      <span>
                        <strong>{opts.data.transportLabels[k]}</strong>
                        <small>
                          {k === 'car' ? 'parcare inclusă' : `${money(price)} d/î`} · {origin.hours[k]}h
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pkg-step">
              <span className="step-label">
                <span className="step-num">3</span> <strong>Cazare</strong>
              </span>
              <div className="acc-grid">
                {[{ id: 'none', name: 'Fără cazare', desc: 'Am unde sta', perNight: 0 }, ...opts.data.accommodations].map((a) => (
                  <button key={a.id} type="button" className={`acc-opt ${p.accommodation === a.id ? 'is-on' : ''}`} onClick={() => set('accommodation')(a.id)}>
                    <BedDouble size={18} />
                    <strong>{a.name}</strong>
                    <span className="dim small">{a.desc}</span>
                    {a.perNight > 0 && <span className="small">de la {money(a.perNight)}/pers/noapte</span>}
                  </button>
                ))}
              </div>
              <div className="row-between">
                <span>Persoane</span>
                <Stepper value={p.persons} onChange={set('persons')} max={10} label="Persoane" />
              </div>
              {p.accommodation !== 'none' && (
                <div className="row-between">
                  <span>Nopți</span>
                  <Stepper value={p.nights} onChange={set('nights')} min={1} max={10} label="Nopți" />
                </div>
              )}
            </div>
          </div>

          <aside className="pkg-summary">
            <div className="side-sticky">
              <h3 className="h4">Pachetul tău</h3>
              {error && <p className="form-error">{error}</p>}
              {quote && (
                <>
                  <div className="sum-line">
                    <span className="with-icon">
                      <Ticket size={16} /> {quote.tier.name}
                    </span>
                    <span>{money(quote.tier.price)}</span>
                  </div>
                  <div className="sum-line">
                    <span className="with-icon">
                      {(() => {
                        const I = TICONS[quote.transport.id];
                        return <I size={16} />;
                      })()}{' '}
                      {quote.transport.label}
                    </span>
                    <span>{money(quote.transport.price)}</span>
                  </div>
                  <div className="sum-line">
                    <span className="with-icon">
                      <BedDouble size={16} /> {quote.accommodation.label}
                    </span>
                    <span>{money(quote.accommodation.perPersonPerNight * quote.nights)}</span>
                  </div>
                  <div className="sum-line">
                    <span className="muted">Per persoană</span>
                    <strong>{money(quote.perPerson)}</strong>
                  </div>
                  <div className="sum-line">
                    <span className="with-icon ok-text">
                      <Percent size={16} /> Reducere pachet 5%
                    </span>
                    <span className="ok-text">−{money(quote.discount)}</span>
                  </div>
                  <div className="sum-total">
                    <span>
                      Total · {quote.persons} {quote.persons === 1 ? 'persoană' : 'persoane'}
                    </span>
                    <strong className="h3">{money(quote.total)}</strong>
                  </div>
                  <p className="dim small with-icon">
                    <Clock size={14} /> ~{quote.transport.hours}h de drum din {quote.origin}. Poți plăti și în rate.
                  </p>
                  <div className="booking-ctas">
                    <button className="btn btn-ghost" onClick={() => addToCart(false)}>
                      În coș
                    </button>
                    <button className="btn btn-primary" onClick={() => addToCart(true)}>
                      Rezervă <ArrowRight size={18} />
                    </button>
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
