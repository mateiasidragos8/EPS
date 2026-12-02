import { Link } from 'react-router-dom';
import { ArrowUpRight, MapPin } from 'lucide-react';
import Poster from './Poster.jsx';
import { dateChip, fmtRange, money } from '../lib/format.js';
import { t } from '../lib/i18n.js';

const VENUE_NAMES = {
  'nibiru-arena': 'NIBIRU Arena',
  promenada: 'Promenada · Center Stage',
  'the-beer-garden': 'Berăria NIBIRU',
};

export function PriceTag({ ev }) {
  if (ev.comingSoon) return <span className="price-tag is-soon">{t('În curând')}</span>;
  if (ev.includedInPromenada) return <span className="price-tag is-included">{t('Inclus în Promenadă')}</span>;
  return (
    <span className="price-tag">
      <small>{t('de la')}</small> {money(ev.priceFrom)}
    </span>
  );
}

export default function EventCard({ ev, variant = 'default' }) {
  const chip = dateChip(ev.start);
  return (
    <Link to={`/event/${ev.slug}`} className={`event-card event-card-${variant}`}>
      <Poster palette={ev.palette} seed={ev.slug} className="event-card-poster">
        <div className="date-chip">
          <strong>{chip.day}</strong>
          <span>{chip.month}</span>
        </div>
        <span className={`cat-chip cat-${ev.category}`}>{t(ev.categoryLabel)}</span>
        {ev.status && <span className={`status-chip is-${ev.status}`}>{ev.status === 'cancelled' ? t('Anulat') : t('Amânat')}</span>}
        {variant === 'feature' && <div className="poster-title">{ev.short || ev.title}</div>}
      </Poster>
      <div className="event-card-body">
        <div className="event-card-meta">
          <span>{fmtRange(ev.start, ev.end)}</span>
          <span className="dot" />
          <span className="with-icon">
            <MapPin size={13} /> {t(VENUE_NAMES[ev.venue] || ev.venue || ev.city || '')}
          </span>
        </div>
        <h3 className="event-card-title">{ev.title}</h3>
        {ev.pricePhase && !ev.status && <span className="tag is-phase is-small">{t(ev.pricePhase)}</span>}
        {ev.seriesDates > 1 && <span className="tag is-small is-series">{t('Turneu · {n} date', { n: ev.seriesDates })}</span>}
        {ev.genre && <p className="event-card-genre">{ev.genre}</p>}
        <div className="event-card-foot">
          <PriceTag ev={ev} />
          <span className="arrow-btn" aria-hidden="true">
            <ArrowUpRight size={18} />
          </span>
        </div>
      </div>
    </Link>
  );
}

export function EventRow({ ev, action }) {
  const chip = dateChip(ev.start);
  return (
    <div className="event-row">
      <div className="date-block">
        <strong>{chip.day}</strong>
        <span>{chip.month}</span>
        <em>{chip.weekday.slice(0, 3)}</em>
      </div>
      <Poster palette={ev.palette} seed={ev.slug} className="event-row-poster" horizon={false} />
      <div className="event-row-main">
        <span className={`cat-chip cat-${ev.category} is-inline`}>{t(ev.categoryLabel)}</span>
        <Link to={`/event/${ev.slug}`} className="event-row-title">
          {ev.title}
        </Link>
        <span className="muted small">
          {ev.time} · {VENUE_NAMES[ev.venue]}
        </span>
      </div>
      <div className="event-row-side">
        <PriceTag ev={ev} />
        {action}
      </div>
    </div>
  );
}
