import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, CalendarDays, X } from 'lucide-react';
import { useApi } from '../lib/api.js';
import EventCard from '../components/EventCard.jsx';
import { Chip, Loader, ErrorState, Marquee } from '../components/ui.jsx';
import { FestivalCard } from './Home.jsx';
import { t } from '../lib/i18n.js';

const TABS = [
  ['all', 'Toate'],
  ['festival', 'Festivaluri'],
  ['center-stage', 'Center Stage'],
  ['arena', 'NIBIRU Arena'],
  ['berarie', 'Berăria NIBIRU'],
];
const MONTHS = [
  ['', 'Tot sezonul'],
  ['06', 'Iunie'],
  ['07', 'Iulie'],
  ['08', 'August'],
  ['09', 'Septembrie'],
];

export default function Events() {
  const [params, setParams] = useSearchParams();
  const category = params.get('category') || 'all';
  const month = params.get('month') || '';
  const sort = params.get('sort') || 'date';
  const [q, setQ] = useState(params.get('q') || '');

  // debounce căutare -> URL
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (q) next.set('q', q);
      else next.delete('q');
      if (next.toString() !== params.toString()) setParams(next, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value && value !== 'all' && !(key === 'sort' && value === 'date')) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const query = useMemo(() => {
    const s = new URLSearchParams();
    if (category !== 'all') s.set('category', category);
    if (month) s.set('month', month);
    if (sort !== 'date') s.set('sort', sort);
    if (params.get('q')) s.set('q', params.get('q'));
    return `/events?${s}`;
  }, [category, month, sort, params]);

  const { data, loading, error } = useApi(query);
  const festivals = useApi('/events?category=festival');
  const filtered = category !== 'all' || month || params.get('q');

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">{t('Bilete · Sezonul 2027')}</span>
          <h1 className="display-lg">
            {t('74 de zile.')} <span className="grad-text">{t('Sute de evenimente.')}</span>
          </h1>
          <div className="btn-row">
            <Link to="/calendar" className="btn btn-glass">
              <CalendarDays size={18} /> {t('Vezi calendarul complet')}
            </Link>
          </div>
        </div>
      </section>

      {!filtered && (
        <section className="section-tight">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="eyebrow">{t('Ce urmează în 2027')}</span>
                <h2 className="h2">{t('Festivaluri')}</h2>
              </div>
            </div>
            <div className="fest-grid">
              {festivals.data?.items.map((ev) => (
                <FestivalCard key={ev.slug} ev={ev} />
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section-tight" id="toate">
        <div className="container">
          <div className="filter-bar">
            <div className="chips-scroll">
              {TABS.map(([v, l]) => (
                <Chip key={v} active={category === v} onClick={() => setParam('category', v)}>
                  {t(l)}
                </Chip>
              ))}
            </div>
            <div className="filter-controls">
              <label className="search">
                <Search size={18} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Caută artist, festival…')} aria-label={t('Caută evenimente')} />
                {q && (
                  <button type="button" onClick={() => setQ('')} aria-label={t('Șterge căutarea')}>
                    <X size={16} />
                  </button>
                )}
              </label>
              <select value={month} onChange={(e) => setParam('month', e.target.value)} aria-label={t('Lună')}>
                {MONTHS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {t(l)}
                  </option>
                ))}
              </select>
              <select value={sort} onChange={(e) => setParam('sort', e.target.value)} aria-label={t('Sortare')}>
                <option value="date">{t('După dată')}</option>
                <option value="price">{t('Preț crescător')}</option>
              </select>
            </div>
          </div>

          <p className="result-count muted">{loading ? t('Se caută…') : `${data?.total ?? 0} ${t('evenimente')}`}</p>

          {error ? (
            <ErrorState error={error} />
          ) : loading && !data ? (
            <Loader />
          ) : data?.items.length === 0 ? (
            <div className="empty-state">
              <h3 className="h4">{t('Niciun eveniment găsit')}</h3>
              <p className="muted">{t('Încearcă alt filtru sau caută după alt artist.')}</p>
              <button className="btn btn-glass" onClick={() => { setQ(''); setParams({}, { replace: true }); }}>
                {t('Resetează filtrele')}
              </button>
            </div>
          ) : (
            <div className="event-grid">
              {data?.items.map((ev) => (
                <EventCard key={ev.slug} ev={ev} />
              ))}
            </div>
          )}
        </div>
      </section>

      <Marquee items={['Galaxia', 'Nebula X', 'K-Pop Days', 'Rock Days', 'STARDUST', 'Retrograde']} className="marquee-hero" />
    </div>
  );
}
