import { useEffect, useRef, useState } from 'react';
import { Globe, Check } from 'lucide-react';
import { useLocale } from '../context/LocaleContext.jsx';
import { LANGS, CURRENCY_LABELS, t } from '../lib/i18n.js';

/** Alegerea limbii și a monedei de afișare (prețurile convertite la cursul BNR; plata rămâne în RON). */
export default function LocaleSwitcher({ inline = false }) {
  const { lang, currency, currencies, fxDate, fxSource, setLang, setCurrency } = useLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const panel = (
    <div className={inline ? 'locale-inline' : 'locale-pop'} role={inline ? undefined : 'dialog'} aria-label={t('Limbă și monedă')}>
      <span className="locale-title dim small">{t('Limbă')}</span>
      <div className="locale-langs">
        {LANGS.map((l) => (
          <button key={l.id} type="button" className={`locale-opt ${lang === l.id ? 'is-active' : ''}`} onClick={() => setLang(l.id)} aria-pressed={lang === l.id} lang={l.id}>
            {l.label} {lang === l.id && <Check size={14} />}
          </button>
        ))}
      </div>
      <label className="locale-title dim small" htmlFor={inline ? 'cur-inline' : 'cur-pop'}>
        {t('Monedă de afișare')}
      </label>
      <select id={inline ? 'cur-inline' : 'cur-pop'} className="locale-select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {currencies.map((c) => (
          <option key={c} value={c}>
            {CURRENCY_LABELS[c] || c}
          </option>
        ))}
      </select>
      <p className="dim small locale-note">
        {currency === 'RON'
          ? t('Plata se face în lei (RON).')
          : t('Prețurile sunt orientative, la cursul {src} din {date}. Plata se face în lei (RON); banca ta face conversia.', { src: fxSource === 'BNR' ? 'BNR' : t('estimat'), date: fxDate || '—' })}
      </p>
    </div>
  );

  if (inline) return panel;
  return (
    <div className="locale" ref={ref}>
      <button type="button" className="icon-btn locale-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t('Limbă și monedă')}>
        <Globe size={18} />
        <span className="locale-code">
          {lang.toUpperCase()}
          {currency !== 'RON' && <span className="dim"> · {currency}</span>}
        </span>
      </button>
      {open && panel}
    </div>
  );
}
