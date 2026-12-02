// Pagina publică a unui turneu / serii: toate datele, pe luni, cu orașul, sala și prețul.
import { Link, useParams } from 'react-router-dom';
import { Route, MapPin, Armchair, Repeat } from 'lucide-react';
import { useApi } from '../lib/api.js';
import Poster from '../components/Poster.jsx';
import { Loader, ErrorState } from '../components/ui.jsx';
import { money, dateChip } from '../lib/format.js';
import { t, getLocale } from '../lib/i18n.js';

export default function SeriesPage() {
  const { slug } = useParams();
  const { data: s, loading, error } = useApi(`/series/${slug}`);
  if (loading && !s) return <Loader />;
  if (error) return <div className="page container"><ErrorState error={error} /></div>;
  const months = new Map();
  for (const p of s.performances) {
    const k = p.start.slice(0, 7);
    if (!months.has(k)) months.set(k, []);
    months.get(k).push(p);
  }
  const monthName = (k) => new Date(`${k}-01T12:00:00`).toLocaleDateString(getLocale().locale, { month: 'long', year: 'numeric' });
  return (
    <div className="page">
      <section className="page-hero compact series-hero">
        <Poster palette={s.palette} seed={s.slug} className="series-hero-art" horizon={false} />
        <div className="container">
          <span className="eyebrow with-icon">
            <Route size={14} /> {t('Turneu · {n} date', { n: s.performances.length })} · {s.cities.join(' · ')}
          </span>
          <h1 className="display-md">{s.title}</h1>
          {s.description && <p className="lead">{s.description}</p>}
          {s.lineup?.length > 0 && <p className="muted">{s.lineup.join(' · ')}</p>}
        </div>
      </section>
      <section className="section-tight">
        <div className="container narrow">
          {!s.performances.length && <p className="muted">{t('Nu sunt date în vânzare momentan.')}</p>}
          {[...months.entries()].map(([k, list]) => (
            <div key={k} className="series-month">
              <h2 className="h4 upper dim">{monthName(k)}</h2>
              {list.map((p) => (
                <Link key={p.slug} to={`/event/${p.slug}`} className={`series-row ${p.soldOut || p.status === 'cancelled' ? 'is-out' : ''}`}>
                  <span className="date-block">
                    <strong>{dateChip(p.start).day}</strong>
                    <span>{dateChip(p.start).month}</span>
                    <em>{p.time}</em>
                  </span>
                  <span className="series-row-main">
                    <strong>{p.city}</strong>
                    <span className="dim small with-icon">
                      <MapPin size={13} /> {p.venue}
                      {p.seated && (
                        <>
                          {' '}
                          · <Armchair size={13} /> {t('locuri numerotate')}
                        </>
                      )}
                    </span>
                  </span>
                  <span className="series-row-side">
                    {p.status === 'cancelled' ? (
                      <span className="tag is-bad">{t('Anulat')}</span>
                    ) : p.status === 'postponed' ? (
                      <span className="tag is-warn">{t('Amânat')}</span>
                    ) : p.soldOut ? (
                      <span className="tag">{t('Sold out')}</span>
                    ) : (
                      <>
                        {p.fewLeft && <span className="tag is-warn is-small">{t('Ultimele bilete')}</span>}
                        <span className="btn btn-primary btn-sm">
                          {t('Bilete')} · {money(p.priceFrom)}
                        </span>
                      </>
                    )}
                  </span>
                </Link>
              ))}
            </div>
          ))}
          {s.exchange?.enabled && (
            <p className="dim small with-icon">
              <Repeat size={14} /> {s.exchange.fee > 0 ? t('Poți muta biletul pe altă dată din cont (taxă {f}).', { f: money(s.exchange.fee) }) : t('Poți muta biletul pe altă dată din cont, fără taxă.')}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
