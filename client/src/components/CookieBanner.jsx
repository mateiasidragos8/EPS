import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cookie } from 'lucide-react';
import { storage } from '../lib/api.js';
import { t } from '../lib/i18n.js';

const DEFAULT = { necessary: true, stats: false, marketing: false };

export default function CookieBanner() {
  const [open, setOpen] = useState(() => !storage.get('nb_cookies'));
  const [custom, setCustom] = useState(false);
  const [prefs, setPrefs] = useState(() => storage.get('nb_cookies', DEFAULT) || DEFAULT);

  useEffect(() => {
    const reopen = () => {
      setOpen(true);
      setCustom(true);
    };
    window.addEventListener('nb:cookies', reopen);
    return () => window.removeEventListener('nb:cookies', reopen);
  }, []);

  const save = (p) => {
    storage.set('nb_cookies', { ...p, necessary: true, savedAt: Date.now() });
    window.dispatchEvent(new Event('nb:consent')); // pixelii se încarcă doar acum, după acord
    setPrefs(p);
    setOpen(false);
    setCustom(false);
  };

  if (!open) return null;
  return (
    <div className="cookie" role="dialog" aria-label={t('Preferințe cookies')}>
      <div className="cookie-head">
        <span className="cookie-icon">
          <Cookie size={20} />
        </span>
        <div>
          <strong>{t('Folosim cookies')}</strong>
          <p className="muted small">
            {t('Pentru ca site-ul să funcționeze și, cu acordul tău, pentru statistici și marketing. Detalii în')}{' '}
            <Link to="/legal/cookies">{t('Politica de cookies')}</Link>.
          </p>
        </div>
      </div>
      {custom && (
        <div className="cookie-options">
          {[
            ['necessary', 'Strict necesare', 'Coș, autentificare, securitate. Mereu active.'],
            ['stats', 'Statistici', 'Ne ajută să înțelegem cum este folosit site-ul (inclusiv harta interactivă).'],
            ['marketing', 'Marketing', 'Reclame relevante pe alte platforme.'],
          ].map(([k, title, desc]) => (
            <label key={k} className="toggle-row">
              <span>
                <strong>{t(title)}</strong>
                <span className="dim small">{t(desc)}</span>
              </span>
              <input
                type="checkbox"
                className="switch"
                checked={k === 'necessary' ? true : Boolean(prefs[k])}
                disabled={k === 'necessary'}
                onChange={(e) => setPrefs((p) => ({ ...p, [k]: e.target.checked }))}
              />
            </label>
          ))}
        </div>
      )}
      <div className="cookie-actions">
        {custom ? (
          <button className="btn btn-ghost btn-sm" onClick={() => save(prefs)}>
            {t('Salvează preferințele')}
          </button>
        ) : (
          <button className="btn btn-ghost btn-sm" onClick={() => setCustom(true)}>
            {t('Personalizează')}
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={() => save(DEFAULT)}>
          {t('Doar necesare')}
        </button>
        <button className="btn btn-primary btn-sm" onClick={() => save({ necessary: true, stats: true, marketing: true })}>
          {t('Accept toate')}
        </button>
      </div>
    </div>
  );
}
