import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Field } from '../components/ui.jsx';
import Poster from '../components/Poster.jsx';
import DemoAccounts from '../components/DemoAccounts.jsx';
import { t } from '../lib/i18n.js';

export default function Auth() {
  const [params] = useSearchParams();
  const explicitNext = params.get('next')?.startsWith('/') ? params.get('next') : null;
  const next = explicitNext || '/profil';
  // logarea cu un cont demo duce la pagina rolului (dacă nu s-a cerut explicit altă pagină)
  const demoNext = useRef(null);
  const [mode, setMode] = useState(params.get('mode') === 'register' ? 'register' : 'login');
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState({ loading: false, error: null });

  useEffect(() => {
    if (user) navigate(demoNext.current || next, { replace: true });
  }, [user, navigate, next]);

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setStatus({ loading: true, error: null });
    try {
      if (mode === 'login') await login(form.email, form.password);
      else await register(form);
    } catch (err) {
      setErrors(err.fields);
      setStatus({ loading: false, error: err.message });
    }
  };

  return (
    <div className="page auth-page">
      <div className="container auth-layout">
        <div className="auth-art">
          <Poster palette={['#ff4fd8', '#7b5cff', '#21d4fd']} seed="auth" />
          <div className="auth-art-text">
            <h2 className="display-md">{t('Biletele tale, mereu la îndemână.')}</h2>
            <p className="muted">{t('Cu un cont NIBIRU îți vezi biletele, faci upgrade și cumperi mai rapid.')}</p>
          </div>
        </div>
        <div className="form-card">
          <div className="seg">
            <button type="button" className={mode === 'login' ? 'is-on' : ''} onClick={() => setMode('login')}>
              {t('Intră în cont')}
            </button>
            <button type="button" className={mode === 'register' ? 'is-on' : ''} onClick={() => setMode('register')}>
              {t('Creează cont')}
            </button>
          </div>
          <form className="form-grid" onSubmit={submit} noValidate>
            {mode === 'register' && (
              <>
                <Field label={t('Prenume')} error={errors.firstName}>
                  <input value={form.firstName} onChange={set('firstName')} autoComplete="given-name" />
                </Field>
                <Field label={t('Nume')} error={errors.lastName}>
                  <input value={form.lastName} onChange={set('lastName')} autoComplete="family-name" />
                </Field>
              </>
            )}
            <Field label="Email" error={errors.email} className="span-2">
              <input type="email" value={form.email} onChange={set('email')} autoComplete="email" />
            </Field>
            {mode === 'register' && (
              <Field label={t('Telefon (opțional)')} className="span-2">
                <input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" />
              </Field>
            )}
            <Field label={t('Parolă')} error={errors.password} className="span-2" hint={mode === 'register' ? t('Minim 8 caractere') : undefined}>
              <input type="password" value={form.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </Field>
            {mode === 'login' && (
              <Link to="/contact" className="small span-2">
                {t('Ai uitat parola? Scrie-ne și te ajutăm.')}
              </Link>
            )}
            {status.error && <p className="form-error span-2">{status.error}</p>}
            <button className="btn btn-primary btn-lg span-2" disabled={status.loading}>
              {status.loading ? t('Un moment…') : mode === 'login' ? t('Intră în cont') : t('Creează cont')}
            </button>
          </form>
          {mode === 'login' && (
            <DemoAccounts
              intro={t('Intră dintr-un click cu un cont pregătit pentru demo.')}
              prefer={explicitNext?.startsWith('/organizator/casa') ? ['cashier'] : explicitNext?.startsWith('/scanner') ? ['scanner'] : explicitNext?.startsWith('/organizator') ? ['owner', 'manager'] : undefined}
              onBeforeLogin={(dest) => {
                demoNext.current = explicitNext || dest;
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
