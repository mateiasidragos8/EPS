import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { CalendarDays, Clock, MapPin, Share2, ChevronRight, Users, Info, ShieldAlert, Check, ArrowRight, Sparkles, Ticket, Dices, ListOrdered, Repeat, Wand2, Footprints, Ban, CalendarClock, TrendingUp, Hourglass } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useCart } from '../context/CartContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import Poster from '../components/Poster.jsx';
import EventCard from '../components/EventCard.jsx';
import PromenadaBooking from '../components/Promenada.jsx';
import SeatPicker from '../components/SeatPicker.jsx';
import { track } from '../lib/track.js';
import { Loader, ErrorState, Stepper, Modal, Field, Check as CheckBox, Chip } from '../components/ui.jsx';
import { eachDay, fmtDay, fmtLong, fmtRangeYear, money, plural } from '../lib/format.js';
import { t as tr } from '../lib/i18n.js';
import { eventDescription, eventSubtitle } from '../i18n/content.js';
import { SeriesDates, AccessInfo } from '../components/SeriesDates.jsx';

function WaitlistModal({ ev, tier, onClose }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const cap = Math.floor(tier.price * 1.1 * 100) / 100;
  const [maxPrice, setMaxPrice] = useState(cap);
  const [autoBuy, setAutoBuy] = useState(Boolean(user?.savedCard));
  const [res, setRes] = useState(null);
  const [error, setError] = useState(null);
  const join = async () => {
    if (!user) return navigate(`/auth?next=/event/${ev.slug}`);
    setError(null);
    try {
      setRes(await api('/waitlist', { method: 'POST', body: { eventSlug: ev.slug, tierId: tier.id, maxPrice: Number(maxPrice), autoBuy } }));
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <Modal open onClose={onClose} title={`${tr('Listă de așteptare')} · ${tr(tier.name)}`}>
      {res ? (
        res.status === 'fulfilled' ? (
          <div className="success-box">
            <Check size={26} />
            <div>
              <strong>{tr('Ai prins un bilet din revânzare!')}</strong>
              <p className="muted small">{tr('L-am cumpărat automat cu cardul salvat. Biletul nou e în contul tău.')}</p>
              <Link to="/profil" className="btn btn-primary btn-sm">
                {tr('Biletele mele')}
              </Link>
            </div>
          </div>
        ) : (
          <div className="success-box">
            <ListOrdered size={26} />
            <div>
              <strong>{tr('Ești #{n} pe listă.', { n: res.position })}</strong>
              <p className="muted small">{res.autoBuy ? tr('Când cineva revinde la cel mult prețul ales, cumpărăm automat pentru tine.') : tr('Te anunțăm și îți rezervăm biletul 15 minute.')}</p>
            </div>
          </div>
        )
      ) : (
        <>
          <p className="muted">{tr('Când cineva își revinde biletul, primul de pe listă îl primește — la preț corect, cel mult valoarea nominală + 10% ({p}).', { p: money(cap) })}</p>
          <Field label={tr('Prețul maxim pe care îl accept (RON)')}>
            <input type="number" value={maxPrice} max={cap} onChange={(e) => setMaxPrice(e.target.value)} />
          </Field>
          <CheckBox checked={autoBuy} onChange={setAutoBuy}>
            {tr('Cumpără automat cu cardul salvat')} {user?.savedCard ? `(${user.savedCard.brand} •••• ${user.savedCard.last4})` : tr('— adaugă întâi un card în cont')}
          </CheckBox>
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-block" onClick={join}>
            {tr('Intră pe listă')}
          </button>
        </>
      )}
    </Modal>
  );
}

/** Faza de preț curentă: „Early Bird · 1/3” + cât mai durează (timp sau bilete) și prețul următor. */
function PhaseBadge({ phase }) {
  const end = phase.endsOn ? Date.parse(`${phase.endsOn}T23:59:59Z`) + 1000 : null;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!end) return undefined;
    const id = setInterval(() => setNow(Date.now()), end - Date.now() < 86_400_000 ? 1000 : 30_000);
    return () => clearInterval(id);
  }, [end]);
  const left = end ? Math.max(0, end - now) : 0;
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  const clock = d > 0 ? tr('{d}z {h}h', { d, h }) : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return (
    <div className="phase-badge">
      <span className="tag is-phase">
        <TrendingUp size={13} /> {tr(phase.name)} · {phase.index + 1}/{phase.total}
      </span>
      {phase.nextPrice != null && (end || phase.ticketsLeft != null) && (
        <span className="phase-next">
          <Hourglass size={13} />
          {end && left > 0 ? tr('Prețul crește la {p} în {t}', { p: money(phase.nextPrice), t: clock }) : null}
          {!end && phase.ticketsLeft != null ? tr('Mai sunt {n} bilete la acest preț, apoi {p}', { n: phase.ticketsLeft, p: money(phase.nextPrice) }) : null}
        </span>
      )}
    </div>
  );
}

function TicketSelector({ ev }) {
  const { add } = useCart();
  const navigate = useNavigate();
  const [qty, setQty] = useState(() => Object.fromEntries(ev.tiers.map((t) => [t.id, 0])));
  const days = useMemo(() => eachDay(ev.start, ev.end), [ev.start, ev.end]);
  const [day, setDay] = useState(days[0]);
  const [waitTier, setWaitTier] = useState(null);

  useEffect(() => {
    setQty(Object.fromEntries(ev.tiers.map((t) => [t.id, 0])));
    setDay(days[0]);
  }, [ev.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = ev.tiers.reduce((s, t) => s + t.price * (qty[t.id] || 0), 0);
  const count = Object.values(qty).reduce((s, n) => s + n, 0);

  const submit = (goCheckout) => {
    ev.tiers.forEach((t) => {
      if (!qty[t.id]) return;
      add({ type: 'event', slug: ev.slug, title: ev.title, tierId: t.id, tierName: t.name, unitPrice: t.price, qty: qty[t.id], date: t.needsDate ? day : undefined, start: ev.start, end: ev.end, palette: ev.palette }, { open: !goCheckout });
    });
    setQty(Object.fromEntries(ev.tiers.map((t) => [t.id, 0])));
    if (goCheckout) navigate('/checkout');
  };

  return (
    <div className="tickets" id="bilete">
      {ev.tiers.map((t) => (
        <div key={t.id} className={`tier ${qty[t.id] ? 'is-on' : ''} ${t.soldOut ? 'is-soldout' : ''}`}>
          <div className="tier-main">
            <div className="row-between">
              <strong className="tier-name">{tr(t.name)}</strong>
              <strong className="tier-price">{money(t.price)}</strong>
            </div>
            <ul className="perks">
              {t.perks.map((p) => (
                <li key={p}>
                  <Check size={14} /> {tr(p)}
                </li>
              ))}
            </ul>
            {t.phase && !t.soldOut && <PhaseBadge phase={t.phase} />}
            {t.available > 0 && t.available < 100 && !t.drop && <span className="tag is-warn">{tr('Doar {n} rămase', { n: t.available })}</span>}
            {t.drop ? (
              <Link to={`/drop/${t.drop.id}`} className="tier-alt">
                <Dices size={16} /> {tr('Se vinde prin coada virtuală cu tragere la sorți')} <ArrowRight size={14} />
              </Link>
            ) : t.soldOut ? (
              <div className="tier-soldout">
                <span className="tag">{tr('Sold out')}</span>
                {t.resale && (
                  <Link to={`/revanzare?event=${ev.slug}`} className="btn btn-glass btn-sm">
                    <Repeat size={14} /> {tr('Revânzare de la {p}', { p: money(t.resale.minPrice) })}
                  </Link>
                )}
                <button className="btn btn-primary btn-sm" onClick={() => setWaitTier(t)}>
                  <ListOrdered size={14} /> {tr('Listă de așteptare')} {t.waitlist > 0 && `(${t.waitlist})`}
                </button>
              </div>
            ) : null}
            {t.needsDate && qty[t.id] > 0 && (
              <div className="day-pick">
                <span className="dim small">{tr('Alege ziua:')}</span>
                <div className="chips-scroll">
                  {days.map((d) => (
                    <button type="button" key={d} className={`chip is-small ${day === d ? 'is-active' : ''}`} onClick={() => setDay(d)}>
                      {fmtDay(d)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {!t.drop && !t.soldOut && <Stepper value={qty[t.id]} min={0} max={Math.min(10, t.available)} onChange={(v) => setQty((q) => ({ ...q, [t.id]: v }))} label={`${tr('Cantitate')} ${tr(t.name)}`} />}
        </div>
      ))}
      <div className="tickets-total">
        <div>
          <span className="dim small">{count ? plural(count, 'bilet', 'bilete') : tr('Alege biletele')}</span>
          <strong className="total-value">{money(total)}</strong>
          {ev.plan && total > 0 && <span className="installment-pill small">{tr('Sau {p} acum + rate lunare', { p: money(10) })}</span>}
        </div>
        <div className="booking-ctas">
          <button className="btn btn-ghost" disabled={!count} onClick={() => submit(false)}>
            {tr('Adaugă în coș')}
          </button>
          <button className="btn btn-primary" disabled={!count} onClick={() => submit(true)}>
            {tr('Cumpără')} <ArrowRight size={18} />
          </button>
        </div>
      </div>
      {(ev.category === 'festival' || ev.seated) && (
        <Link to="/squad" className="tier-alt">
          <Users size={16} /> {tr('Vii cu gașca? Squad Mode: fiecare plătește partea lui')} <ArrowRight size={14} />
        </Link>
      )}
      {waitTier && <WaitlistModal ev={ev} tier={waitTier} onClose={() => setWaitTier(null)} />}
    </div>
  );
}

function ScheduleGenerator({ ev }) {
  const { data } = useApi(`/schedule/${ev.slug}`);
  const days = data ? [...new Set(data.sets.map((s) => s.day))] : [];
  const [day, setDay] = useState(null);
  const [fav, setFav] = useState([]);
  const [plan, setPlan] = useState(null);
  useEffect(() => {
    if (days.length && !day) setDay(days[0]);
  }, [days, day]);
  if (!data) return null;
  const artists = [...new Set(data.sets.filter((s) => s.day === day && !s.artist.startsWith('Resident')).map((s) => s.artist))];
  const generate = async () => setPlan(await api(`/schedule/${ev.slug}/generate`, { method: 'POST', body: { favorites: fav, day } }));
  return (
    <section className="block">
      <h2 className="h3 with-icon">
        <Wand2 size={22} /> {tr('Programul tău, generat')}
      </h2>
      <p className="muted small">{tr('Alege artiștii preferați și îți construim traseul fără suprapuneri, cu timpul de mers între scene. (Program demo pe baza line-up-ului 2026.)')}</p>
      <div className="chips-scroll">
        {days.map((d) => (
          <Chip key={d} active={day === d} onClick={() => { setDay(d); setPlan(null); }}>
            {fmtLong(d, false)}
          </Chip>
        ))}
      </div>
      <div className="chips-scroll wrap" style={{ marginTop: 10 }}>
        {artists.map((a) => (
          <Chip key={a} active={fav.includes(a)} onClick={() => setFav((f) => (f.includes(a) ? f.filter((x) => x !== a) : [...f, a]))}>
            {a}
          </Chip>
        ))}
      </div>
      <button className="btn btn-primary btn-sm" style={{ marginTop: 12 }} onClick={generate}>
        <Sparkles size={15} /> {tr('Generează traseul')}
      </button>
      {plan && (
        <ol className="itinerary">
          {plan.plan.map((s) => (
            <li key={s.id}>
              {s.walkMin > 0 && (
                <span className="walk dim small">
                  <Footprints size={13} /> {tr('{n} min de mers', { n: s.walkMin })}
                </span>
              )}
              <div className={`itin ${fav.includes(s.artist) ? 'is-fav' : ''}`}>
                <b>
                  {s.start}–{s.end}
                </b>
                <span>{s.artist}</span>
                <span className="dim small">{s.stage}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
      {plan && (
        <p className="dim small">
          {tr('Ai prins {a} din {b} preferați.', { a: plan.favoritesCovered, b: plan.favoritesTotal })}
        </p>
      )}
    </section>
  );
}

export default function EventDetail() {
  const { slug } = useParams();
  const { data: ev, loading, error } = useApi(`/events/${slug}`);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (ev) {
      document.title = `${ev.title} — ${fmtRangeYear(ev.start, ev.end)} | NIBIRU`;
      track('event_view', { slug: ev.slug, value: ev.priceFrom });
    }
    return () => {
      document.title = tr('NIBIRU — Vara 2027 · Costinești');
    };
  }, [ev]);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: ev.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* anulat */
    }
  };

  if (loading) return <Loader />;
  if (error)
    return (
      <div className="page container">
        <ErrorState error={error}>
          <Link to="/events" className="btn btn-primary">
            {tr('Înapoi la evenimente')}
          </Link>
        </ErrorState>
      </div>
    );

  const isFestival = ev.category === 'festival';
  const days = eachDay(ev.start, ev.end);

  return (
    <div className="page event-page">
      <section className="event-hero">
        <Poster palette={ev.palette} seed={ev.slug} className="event-hero-bg" />
        <div className="container event-hero-inner">
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link to="/">{tr('Acasă')}</Link>
            <ChevronRight size={14} />
            <Link to={`/events?category=${ev.category}`}>{tr(ev.categoryLabel)}</Link>
            <ChevronRight size={14} />
            <span>{ev.title}</span>
          </nav>
          <span className="glass-chip">{ev.genre || eventSubtitle(ev) || tr(ev.categoryLabel)}</span>
          <h1 className="display-lg">{ev.title}</h1>
          <div className="event-facts">
            <span>
              <CalendarDays size={18} /> {fmtRangeYear(ev.start, ev.end)}
            </span>
            <span>
              <Clock size={18} /> {ev.time}
            </span>
            {ev.venue ? (
              <Link to={ev.venue === 'promenada' ? '/promenada' : `/location/${ev.venue}`}>
                <MapPin size={18} /> {ev.venueInfo?.name}
              </Link>
            ) : (
              <span>
                <MapPin size={18} /> {eventSubtitle(ev)}
              </span>
            )}
          </div>
          <div className="btn-row">
            {(ev.tiers.length > 0 || ev.seatmap) && !ev.cancelled && (
              <a href="#bilete" className="btn btn-primary btn-lg">
                {ev.seatmap ? tr('Alege locul') : tr('Cumpără bilet')} · {tr('de la')} {money(ev.priceFrom)}
              </a>
            )}
            {ev.includedInPromenada && (
              <a href="#rezerva" className="btn btn-primary btn-lg">
                {tr('Inclus în biletul de Promenadă')}
              </a>
            )}
            <button className="btn btn-glass btn-lg" onClick={share}>
              <Share2 size={18} /> {copied ? tr('Link copiat!') : tr('Distribuie')}
            </button>
          </div>
          {ev.cancelled && (
            <p className="event-status is-cancelled">
              <Ban size={18} /> {tr('Eveniment anulat. Cumpărătorii au primit pe email opțiunile de rambursare.')}
            </p>
          )}
          {ev.postponed && (
            <p className="event-status is-postponed">
              <CalendarClock size={18} /> {tr('Eveniment amânat pe {d}. Biletele cumpărate rămân valabile.', { d: fmtLong(ev.start) })}
            </p>
          )}
          {ev.plan && (
            <p className="installment-pill">
              {tr('Poți cumpăra acum și în rate:')} <b>{tr('{p} acum', { p: money(10) })}</b>, {tr('apoi')} {ev.plan.months} × {money(ev.plan.rate)}/{tr('lună')}
            </p>
          )}
        </div>
      </section>

      <div className="container event-layout">
        <div className="event-main">
          <section className="block">
            <h2 className="h3">{tr('Despre eveniment')}</h2>
            <p className="lead">{eventDescription(ev)}</p>
            {isFestival && (
              <div className="row-links">
                <Link to="/profil" className="link-arrow">
                  {tr('Ai deja bilet? Fă upgrade')} <ArrowRight size={16} />
                </Link>
                {ev.recap && (
                  <a href="#recap-2026" className="link-arrow">
                    {tr('Vezi cum a fost anul trecut')} <ArrowRight size={16} />
                  </a>
                )}
                <Link to="/pachete" className="link-arrow">
                  {tr('Pachet cu transport și cazare')} <ArrowRight size={16} />
                </Link>
              </div>
            )}
          </section>

          {ev.seatmap && !ev.comingSoon && !ev.cancelled && (
            <section className="block">
              <h2 className="h3">{tr('Alege locurile')}</h2>
              <SeatPicker ev={ev} />
            </section>
          )}

          {ev.lineup && (isFestival || ev.lineup.length > 0) && (
            <section className="block">
              <h2 className="h3">Lineup</h2>
              {ev.lineup.length ? (
                <div className="lineup-grid">
                  {ev.lineup.map((a) => (
                    <div key={a} className="artist-card">
                      <Poster palette={ev.palette} seed={a} className="artist-poster" horizon={false} />
                      <strong>{a}</strong>
                    </div>
                  ))}
                  {isFestival && (
                    <div className="artist-card is-more">
                      <Sparkles size={22} />
                      <strong>{tr('Mai mulți artiști în curând')}</strong>
                    </div>
                  )}
                </div>
              ) : (
                <p className="muted">{tr('Lineup-ul ediției 2027 va fi anunțat în curând. Urmărește-ne ca să afli primul.')}</p>
              )}
            </section>
          )}

          {isFestival && <ScheduleGenerator ev={ev} />}

          {ev.experiences?.length > 0 && (
            <section className="block">
              <h2 className="h3">{tr('Experiențe exclusive')}</h2>
              <div className="xp-row">
                {ev.experiences.map((x) => (
                  <Link key={x.id} to="/experiente" className="xp-mini">
                    <Poster palette={x.palette} seed={x.id} horizon={false} />
                    <span>
                      <strong>{x.title}</strong>
                      <span className="dim small">{x.tagline}</span>
                      <span className="small">{tr('de la')} {money(x.price)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {ev.recap && (
            <section className="block" id="recap-2026">
              <h2 className="h3">{tr('Așa a fost anul trecut')}</h2>
              <div className="stat-row">
                <div className="stat">
                  <strong>{ev.recap.attendance}</strong>
                  <span>{tr('participanți')}</span>
                </div>
                <div className="stat">
                  <strong>{fmtRangeYear(ev.recap.start, ev.recap.end)}</strong>
                  <span>{tr('ediția 2026')}</span>
                </div>
                <div className="stat">
                  <strong>{plural(ev.recap.days, 'zi', 'zile')}</strong>
                  <span>{tr('de festival')}</span>
                </div>
              </div>
              <span className="dim small upper">{tr('Pe scenă în 2026')}</span>
              <div className="tag-cloud">
                {ev.recap.lineup.map((a) => (
                  <span key={a} className="tag">
                    {a}
                  </span>
                ))}
              </div>
            </section>
          )}

          {days.length > 1 && (
            <section className="block">
              <h2 className="h3">{tr('Program')}</h2>
              <div className="program">
                {days.map((d) => (
                  <div key={d} className="program-day">
                    <strong>{fmtLong(d, false)}</strong>
                    <span className="dim small">{tr('Programul oficial va fi anunțat în curând')}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <AccessInfo access={ev.access} />

          <section className="block">
            <h2 className="h3">{tr('Informații importante')}</h2>
            <div className="info-list">
              <div className="info-item">
                <Users size={20} />
                <p>
                  {tr('Nu există limită de vârstă. Minorii între 15 și 18 ani pot veni neînsoțiți doar cu')} <Link to="/legal/acord-parental">{tr('declarația de acord parental')}</Link> {tr('semnată în original.')}{' '}
                  {tr('Copiii sub 15 ani au acces doar însoțiți de un părinte sau tutore cu bilet valid.')}
                </p>
              </div>
              <div className="info-item">
                <ShieldAlert size={20} />
                <p>
                  {tr('Biletele nu se returnează, dar le poți revinde oficial (maxim valoarea nominală + 10%). Achiziția confirmă acceptarea')} <Link to="/legal/regulament">{tr('Regulamentului Oficial NIBIRU')}</Link>.
                </p>
              </div>
              <div className="info-item">
                <Info size={20} />
                <p>{tr('Biletul are QR dinamic, vizibil în aplicație cu 48h înainte de eveniment. Funcționează și fără semnal.')}</p>
              </div>
            </div>
          </section>
        </div>

        <aside className="event-side">
          <SeriesDates ev={ev} />
          {ev.cancelled ? (
            <div className="side-card">
              <Ban size={26} />
              <h3 className="h4">{tr('Evenimentul a fost anulat')}</h3>
              <p className="muted small">{tr('Biletele nu se mai vând. Dacă ai cumpărat, verifică emailul sau contul pentru rambursare.')}</p>
            </div>
          ) : ev.comingSoon ? (
            <div className="side-card">
              <Ticket size={26} />
              <h3 className="h4">{tr('Biletele vin în curând')}</h3>
              <p className="muted">{tr('Detaliile despre bilete pentru această ediție vor fi anunțate în curând.')}</p>
              <Link to="/presale" className="btn btn-glass btn-block">
                {tr('Presale & drop-uri')}
              </Link>
            </div>
          ) : ev.includedInPromenada ? (
            <>
              <div className="side-card is-accent">
                <strong>{tr('Inclus în biletul de Promenadă')}</strong>
                <p className="muted small">{tr('Concertul de pe Center Stage este inclus în accesul pe Promenada NIBIRU din ziua respectivă.')}</p>
              </div>
              <PromenadaBooking compact />
            </>
          ) : ev.seatmap ? (
            <div className="side-sticky side-card">
              <h3 className="h4">{tr('Locuri numerotate')}</h3>
              <ul className="seat-prices">
                {ev.seatmap.categories.map((c) => (
                  <li key={c.id}>
                    <span className="with-icon">
                      <i className="seat-dot" style={{ background: c.color }} /> {tr(c.name)}
                    </span>
                    <strong>{money(c.price)}</strong>
                  </li>
                ))}
              </ul>
              <a href="#bilete" className="btn btn-primary btn-block">
                {tr('Alege pe hartă')} <ArrowRight size={18} />
              </a>
              <Link to="/squad" className="tier-alt">
                <Users size={16} /> {tr('Vii cu gașca? Squad Mode vă așază împreună')} <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <div className="side-sticky">
              <h3 className="h4">{tr('Alege biletele')}</h3>
              <TicketSelector ev={ev} />
            </div>
          )}
        </aside>
      </div>

      {ev.related?.length > 0 && (
        <section className="section">
          <div className="container">
            <div className="section-head">
              <h2 className="h2">{tr('Îți mai poate plăcea')}</h2>
            </div>
            <div className="event-grid">
              {ev.related.map((r) => (
                <EventCard key={r.slug} ev={r} />
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
