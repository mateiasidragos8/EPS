import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, MapPin, Package, UtensilsCrossed } from 'lucide-react';
import { useApi } from '../../lib/api.js';
import { useTenant } from '../../context/TenantContext.js';
import Poster from '../../components/Poster.jsx';
import EventCard from '../../components/EventCard.jsx';
import { Loader, Countdown } from '../../components/ui.jsx';
import { fmtRangeYear } from '../../lib/format.js';

/** Pagina principală a unui magazin white label (ex. galaxia.nibiru.ro). */
export default function TenantHome() {
  const tenant = useTenant();
  const events = useApi('/events?category=all');
  const xp = useApi('/experiences');
  if (!tenant || events.loading) return <Loader />;
  const main = events.data?.items[0];
  return (
    <div className="page tenant-home">
      <section className="event-hero tenant-hero">
        <Poster palette={tenant.palette} seed={tenant.slug} className="event-hero-bg" />
        <div className="container event-hero-inner">
          <span className="glass-chip">Magazin oficial</span>
          <h1 className="display-xl">{tenant.name}</h1>
          <p className="lead">{tenant.tagline}</p>
          {main && (
            <div className="event-facts">
              <span>
                <CalendarDays size={18} /> {fmtRangeYear(main.start, main.end)}
              </span>
              <span>
                <MapPin size={18} /> NIBIRU, Costinești
              </span>
            </div>
          )}
          {main && (
            <div className="btn-row">
              <Link to={`/event/${main.slug}#bilete`} className="btn btn-primary btn-lg">
                Cumpără bilete <ArrowRight size={18} />
              </Link>
              <Countdown to={`${main.start}T16:00:00`} compact />
            </div>
          )}
        </div>
      </section>
      <section className="section-tight">
        <div className="container">
          <div className="event-grid">
            {events.data?.items.map((e) => (
              <EventCard key={e.slug} ev={e} />
            ))}
          </div>
        </div>
      </section>
      <section className="section-tight">
        <div className="container two-col">
          <Link to="/pachete" className="glass-card is-link">
            <Package size={22} />
            <div>
              <strong>Pachete cu transport și cazare</strong>
              <p className="muted small">Din 9 orașe, cu 5% reducere.</p>
            </div>
            <ArrowRight size={18} />
          </Link>
          <Link to="/experiente" className="glass-card is-link">
            <UtensilsCrossed size={22} />
            <div>
              <strong>Experiențe exclusive</strong>
              <p className="muted small">{xp.data?.length || 0} experiențe disponibile doar aici.</p>
            </div>
            <ArrowRight size={18} />
          </Link>
        </div>
      </section>
    </div>
  );
}
