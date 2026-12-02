import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Minus, Plus, X } from 'lucide-react';
import { t } from '../lib/i18n.js';

export function SectionHead({ eyebrow, title, desc, action, align = 'left' }) {
  return (
    <div className={`section-head ${align === 'center' ? 'is-center' : ''}`}>
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2 className="h2">{title}</h2>
        {desc && <p className="lead">{desc}</p>}
      </div>
      {action && (
        <Link to={action.to} className="link-arrow">
          {action.label} <ArrowRight size={18} />
        </Link>
      )}
    </div>
  );
}

export function Stepper({ value, onChange, min = 1, max = 10, label }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={t('Scade')}>
        <Minus size={16} />
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={t('Crește')}>
        <Plus size={16} />
      </button>
    </div>
  );
}

export function Accordion({ items, defaultOpen = null }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="accordion">
      {items.map((it, i) => {
        const id = it.id ?? i;
        const isOpen = open === id;
        return (
          <div key={id} className={`acc-item ${isOpen ? 'is-open' : ''}`}>
            <button type="button" className="acc-q" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>
              <span>{it.q}</span>
              <ChevronDown size={20} className="acc-icon" />
            </button>
            <div className="acc-a" hidden={!isOpen}>
              <p>{it.a}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Modal({ open, onClose, title, children, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3 className="h4">{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Închide">
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Countdown({ to, compact = false }) {
  const target = new Date(to).getTime();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const diff = Math.max(0, target - now);
  const parts = [
    ['zile', Math.floor(diff / 86_400_000)],
    ['ore', Math.floor(diff / 3_600_000) % 24],
    ['min', Math.floor(diff / 60_000) % 60],
    ['sec', Math.floor(diff / 1000) % 60],
  ];
  return (
    <div className={`countdown ${compact ? 'is-compact' : ''}`} aria-label={t('Timp rămas')}>
      {parts.map(([label, v]) => (
        <div key={label} className="cd-cell">
          <strong>{String(v).padStart(2, '0')}</strong>
          <span>{t(label)}</span>
        </div>
      ))}
    </div>
  );
}

export function Marquee({ items, speed = 40, className = '' }) {
  const row = [...items, ...items];
  return (
    <div className={`marquee ${className}`} aria-hidden="true">
      <div className="marquee-track" style={{ animationDuration: `${speed}s` }}>
        {row.map((t, i) => (
          <span key={i} className="marquee-item">
            {t}
            <i className="marquee-dot" />
          </span>
        ))}
      </div>
    </div>
  );
}

export function Field({ label, error, children, hint, className = '' }) {
  return (
    <label className={`field ${error ? 'has-error' : ''} ${className}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Check({ checked, onChange, children, error }) {
  return (
    <label className={`check ${error ? 'has-error' : ''}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="check-box" aria-hidden="true" />
      <span className="check-text">
        {children}
        {error && <em className="field-error">{error}</em>}
      </span>
    </label>
  );
}

export function Loader({ label }) {
  return (
    <div className="loader" role="status">
      <span className="loader-orb" />
      <span>{label || t('Se încarcă…')}</span>
    </div>
  );
}

export function ErrorState({ error, children }) {
  return (
    <div className="empty-state">
      <h3 className="h4">{error?.status === 404 ? t('Nu am găsit ce cauți') : t('Ceva n-a mers bine')}</h3>
      <p className="muted">{error?.message}</p>
      {children}
    </div>
  );
}

export function Chip({ active, onClick, children }) {
  return (
    <button type="button" className={`chip ${active ? 'is-active' : ''}`} onClick={onClick} aria-pressed={active}>
      {children}
    </button>
  );
}
