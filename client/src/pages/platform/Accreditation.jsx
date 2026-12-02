// Cerere de acreditare (presă, voluntari, furnizori): lista evenimentelor + formularul pentru un eveniment.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Field, Check, Loader, ErrorState } from '../../components/ui.jsx';
import Poster from '../../components/Poster.jsx';
import { fmtRangeYear } from '../../lib/format.js';
import { t } from '../../lib/i18n.js';

function EventList() {
  const { data, loading, error } = useApi('/accreditations');
  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container narrow">
          <span className="eyebrow">{t('Acreditări')}</span>
          <h1 className="display-md">{t('Presă, voluntari, furnizori')}</h1>
          <p className="lead">{t('Cere acreditare pentru un eveniment. După aprobare, acreditarea apare în contul tău cu un cod QR dinamic, valabil doar în zonele tale.')}</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container narrow">
          {loading && <Loader />}
          {error && <ErrorState error={error} />}
          <div className="acc-events">
            {data?.map((e) => (
              <Link key={e.slug} to={`/acreditare/${e.slug}`} className="acc-event-card">
                <Poster palette={e.palette} seed={e.slug} horizon={false} className="acc-event-art" />
                <span>
                  <strong>{e.title}</strong>
                  <span className="dim small">{fmtRangeYear(e.start, e.end)}</span>
                  <span className="small">{e.open.map((c) => t(c)).join(' · ')}</span>
                </span>
                <ArrowRight size={18} />
              </Link>
            ))}
          </div>
          {data && !data.length && <p className="muted">{t('Momentan nu există cereri de acreditare deschise.')}</p>}
        </div>
      </section>
    </div>
  );
}

function ApplyForm({ slug }) {
  const { user } = useAuth();
  const { data, loading, error } = useApi(`/accreditations/${slug}/form`);
  const [f, setF] = useState({ category: '', name: '', email: '', phone: '', organization: '', role: '', links: '', motivation: '', consent: false });
  const [errors, setErrors] = useState({});
  const [state, setState] = useState({ busy: false, done: false, error: null });

  useEffect(() => {
    if (user) setF((x) => ({ ...x, name: x.name || `${user.firstName} ${user.lastName}`.trim(), email: x.email || user.email }));
  }, [user]);
  useEffect(() => {
    if (data?.categories?.length && !f.category) setF((x) => ({ ...x, category: data.categories[0].id }));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <Loader />;
  if (error) return <div className="page container"><ErrorState error={error} /></div>;
  const set = (k) => (v) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, done: false, error: null });
    try {
      await api(`/accreditations/${slug}/apply`, { method: 'POST', body: f });
      setState({ busy: false, done: true, error: null });
    } catch (err) {
      setErrors(err.fields || {});
      setState({ busy: false, done: false, error: err.message });
    }
  };
  const ev = data.event;
  const press = f.category === 'press';

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container narrow">
          <p className="acc-back">
            <Link to="/acreditare" className="link-arrow is-back">
              ← {t('Toate evenimentele')}
            </Link>
          </p>
          <span className="eyebrow">{t('Cerere de acreditare')}</span>
          <h1 className="display-md">{ev.title}</h1>
          <p className="muted">{fmtRangeYear(ev.start, ev.end)}</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container narrow">
          {state.done ? (
            <div className="confirm-card">
              <CheckCircle2 size={44} className="ok-text" />
              <h2 className="h3">{t('Cererea a fost trimisă')}</h2>
              <p className="muted">{t('Organizatorul o analizează. După aprobare, acreditarea apare în cont, cu QR dinamic, și primești o notificare.')}</p>
              {user ? (
                <Link to="/profil#acreditari" className="btn btn-primary">
                  {t('Mergi la cont')}
                </Link>
              ) : (
                <Link to={`/auth?mode=register&next=/profil`} className="btn btn-primary">
                  {t('Creează cont cu același email')}
                </Link>
              )}
            </div>
          ) : (
            <form className="form-card" onSubmit={submit} noValidate>
              <fieldset className="acc-cats">
                <legend className="field-label">{t('Categoria')}</legend>
                {data.categories.map((c) => (
                  <label key={c.id} className={`acc-cat-opt ${f.category === c.id ? 'is-on' : ''}`} style={{ '--acc': c.color }}>
                    <input type="radio" name="category" value={c.id} checked={f.category === c.id} onChange={() => set('category')(c.id)} />
                    <BadgeCheck size={18} />
                    <span>
                      <strong>{t(c.name)}</strong>
                      <span className="dim small">
                        {t('Zone')}: {c.zones.map((z) => t(z)).join(', ')}
                      </span>
                    </span>
                  </label>
                ))}
                {errors.category && <span className="field-error">{errors.category}</span>}
              </fieldset>
              <div className="form-grid">
                <Field label={t('Nume complet')} error={errors.name && t(errors.name)}>
                  <input value={f.name} onChange={(e) => set('name')(e.target.value)} autoComplete="name" />
                </Field>
                <Field label="Email" error={errors.email && t(errors.email)}>
                  <input type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} autoComplete="email" />
                </Field>
                <Field label={t('Telefon')}>
                  <input type="tel" value={f.phone} onChange={(e) => set('phone')(e.target.value)} autoComplete="tel" />
                </Field>
                <Field label={press ? t('Publicația') : t('Organizația / firma')} error={errors.organization && t(errors.organization)}>
                  <input value={f.organization} onChange={(e) => set('organization')(e.target.value)} />
                </Field>
                <Field label={press ? t('Rol (reporter, fotograf, video…)') : t('Rol')}>
                  <input value={f.role} onChange={(e) => set('role')(e.target.value)} />
                </Field>
                <Field label={press ? t('Linkuri către articole / portofoliu') : t('Linkuri (opțional)')}>
                  <input value={f.links} onChange={(e) => set('links')(e.target.value)} placeholder="https://…" />
                </Field>
                <Field label={t('De ce vrei acreditare?')} className="span-2">
                  <textarea rows={4} value={f.motivation} onChange={(e) => set('motivation')(e.target.value)} />
                </Field>
              </div>
              <Check checked={f.consent} onChange={set('consent')} error={errors.consent && t(errors.consent)}>
                {t('Sunt de acord ca organizatorul să-mi folosească datele pentru analiza cererii și pentru acreditare (acces în zone, jurnal de intrări).')}
              </Check>
              {state.error && <p className="form-error">{t(state.error)}</p>}
              <button className="btn btn-primary btn-lg btn-block" disabled={state.busy}>
                {state.busy ? t('Se trimite…') : t('Trimite cererea')}
              </button>
              <p className="dim small with-icon">
                <ShieldCheck size={14} /> {t('Acreditarea folosește același QR dinamic ca biletele: se schimbă la 15 secunde, deci nu poate fi copiată.')}
              </p>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

export default function Accreditation() {
  const { slug } = useParams();
  return slug ? <ApplyForm slug={slug} /> : <EventList />;
}
