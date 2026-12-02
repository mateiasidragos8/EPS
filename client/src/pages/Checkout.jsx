import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Timer, Lock, ShoppingBag, UserCheck, ShieldCheck, CreditCard, ArrowLeft, AlertTriangle, Tag, Building2, X, Sparkles } from 'lucide-react';
import { ExpressButtons, ExpressSheet } from '../components/ExpressPay.jsx';
import { useTenant } from '../context/TenantContext.js';
import { api, currentReferral } from '../lib/api.js';
import { attribution, track } from '../lib/track.js';
import { useCart } from '../context/CartContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { CartLine } from '../components/CartDrawer.jsx';
import { Field, Check } from '../components/ui.jsx';
import PhoneInput from '../components/PhoneInput.jsx';
import { money, moneyRON, moneyBoth } from '../lib/format.js';
import { useMeta } from '../lib/useMeta.js';
import { t } from '../lib/i18n.js';
import { useLocale } from '../context/LocaleContext.jsx';

const COUNTIES = ['Alba', 'Arad', 'Argeș', 'Bacău', 'Bihor', 'Bistrița-Năsăud', 'Botoșani', 'Brașov', 'Brăila', 'București', 'Buzău', 'Caraș-Severin', 'Călărași', 'Cluj', 'Constanța', 'Covasna', 'Dâmbovița', 'Dolj', 'Galați', 'Giurgiu', 'Gorj', 'Harghita', 'Hunedoara', 'Ialomița', 'Iași', 'Ilfov', 'Maramureș', 'Mehedinți', 'Mureș', 'Neamț', 'Olt', 'Prahova', 'Satu Mare', 'Sălaj', 'Sibiu', 'Suceava', 'Teleorman', 'Timiș', 'Tulcea', 'Vaslui', 'Vâlcea', 'Vrancea'];
const COUNTRIES = ['România', 'Republica Moldova', 'Bulgaria', 'Ungaria', 'Germania', 'Italia', 'Spania', 'Franța', 'Regatul Unit', 'Austria', 'Olanda', 'Belgia', 'Altă țară'];
const HOLD_SECONDS = 5 * 60;

function useHoldTimer() {
  const [left, setLeft] = useState(HOLD_SECONDS);
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  return [left, () => setLeft(HOLD_SECONDS)];
}

export default function Checkout() {
  const cart = useCart();
  const { user, login } = useAuth();
  const { currency, fxDate, fxSource } = useLocale();
  const navigate = useNavigate();
  const meta = useMeta();
  const [left, restart] = useHoldTimer();
  const [mode, setMode] = useState(user ? 'account' : 'guest');
  const [quote, setQuote] = useState({ data: null, error: null });
  const [installments, setInstallments] = useState(false);
  const [usePoints, setUsePoints] = useState(false);
  const [wallet, setWallet] = useState(null);
  const tenant = useTenant();
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [loginForm, setLoginForm] = useState({ email: '', password: '', error: null, loading: false });

  const [c, setC] = useState({ email: '', firstName: '', lastName: '', dial: '+40', phone: '', country: 'România', city: '', county: '' });
  const [consents, setConsents] = useState({ terms: false, operator: false, nonRefundable: false, marketing: false });

  useEffect(() => {
    if (user) {
      setMode('account');
      setC((p) => ({ ...p, email: p.email || user.email, firstName: p.firstName || user.firstName, lastName: p.lastName || user.lastName, phone: p.phone || user.phone || '' }));
    }
  }, [user]);

  const [promo, setPromo] = useState({ input: '', applied: null, error: null });
  const [billing, setBilling] = useState({ company: false, cif: '' });
  const [params] = useSearchParams();

  // Prețul autoritar vine de la server (inclusiv reducerea codului promoțional).
  const payloadKey = JSON.stringify(cart.payload);
  useEffect(() => {
    if (!cart.items.length) return;
    api('/cart/quote', { method: 'POST', body: { items: cart.payload, promoCode: promo.applied, usePoints, installments } })
      .then((data) => setQuote({ data, error: null }))
      .catch((error) => {
        if (promo.applied && error.fields?.promo) setPromo((p) => ({ ...p, applied: null, error: error.message }));
        else setQuote({ data: null, error });
      });
  }, [payloadKey, promo.applied, usePoints, installments, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Link de recuperare a coșului abandonat (din email): refacem coșul și aplicăm codul primit
  useEffect(() => {
    const token = params.get('recover');
    if (!token) return;
    api(`/cart/recover/${token}`)
      .then((r) => {
        cart.clear();
        r.items.forEach((i) => cart.add(i, { open: false }));
        if (r.promoCode) setPromo({ input: r.promoCode, applied: r.promoCode, error: null });
        setC((p) => ({ ...p, email: p.email || r.customer.email, firstName: p.firstName || r.customer.firstName, lastName: p.lastName || r.customer.lastName }));
      })
      .catch((e) => setFormError(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cart.items.length) track('checkout_start', { value: cart.subtotal });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setField = (k) => (v) => {
    setC((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const setConsent = (k) => (v) => {
    setConsents((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const doLogin = async (e) => {
    e.preventDefault();
    setLoginForm((f) => ({ ...f, loading: true, error: null }));
    try {
      await login(loginForm.email, loginForm.password);
      setLoginForm({ email: '', password: '', error: null, loading: false });
    } catch (err) {
      setLoginForm((f) => ({ ...f, loading: false, error: err.message }));
    }
  };

  const createOrder = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      const o = await api('/orders', {
        method: 'POST',
        body: { items: cart.payload, customer: c, consents, installments, usePoints: usePoints && !installments, ref: currentReferral(), promoCode: promo.applied, billing: billing.company ? { type: 'company', cif: billing.cif } : { type: 'person' }, attribution: attribution() },
      });
      setOrder(o);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setErrors(err.fields);
      setFormError(err.message);
      if (err.fields?.promo) setPromo((p) => ({ ...p, applied: null, error: err.fields.promo }));
    } finally {
      setBusy(false);
    }
  };

  const applyPromo = () => {
    const code = promo.input.trim();
    if (code) setPromo({ input: code, applied: code.toUpperCase(), error: null });
  };

  const pay = async () => {
    setBusy(true);
    setFormError(null);
    try {
      const paid = await api(`/orders/${order.id}/pay`, { method: 'POST', body: { method: 'card' } });
      cart.clear();
      navigate(`/comanda/${paid.id}`);
    } catch (err) {
      setFormError(err.message);
      setBusy(false);
    }
  };

  if (!cart.items.length && !order) {
    return (
      <div className="page container">
        <div className="empty-state" style={{ marginTop: 120 }}>
          <span className="empty-icon">
            <ShoppingBag size={28} />
          </span>
          <h1 className="h3">{t('Niciun eveniment selectat')}</h1>
          <p className="muted">{t('Întoarce-te și alege un eveniment sau biletul de Promenadă pentru a continua.')}</p>
          <div className="btn-row center">
            <Link to="/events" className="btn btn-primary">
              {t('Vezi evenimentele')}
            </Link>
            <Link to="/promenada#rezerva" className="btn btn-glass">
              {t('Bilet Promenadă')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const expired = left === 0 && !order;
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  const q = quote.data;

  return (
    <div className="page checkout">
      <div className="container">
        <div className="checkout-top">
          <Link to="/events" className="link-arrow is-back">
            <ArrowLeft size={16} /> {t('Continuă cumpărăturile')}
          </Link>
          {!order && (
            <div className={`hold-timer ${left < 60 ? 'is-low' : ''}`}>
              <Timer size={18} /> {t('Finalizează comanda în:')} <strong>{mm}:{ss}</strong>
            </div>
          )}
        </div>
        <h1 className="display-md">{order ? t('Plată') : 'Checkout'}</h1>

        <div className="checkout-layout">
          <div className="checkout-main">
            {order ? (
              <div className="pay-card">
                <span className="pay-icon">
                  <CreditCard size={28} />
                </span>
                <h2 className="h3">{t('Comanda {n} a fost creată', { n: order.number })}</h2>
                <p className="muted">
                  {t('De plată acum:')} <b>{moneyBoth(order.dueNow)}</b>
                  {order.installments && (
                    <>
                      {' '}
                      · {t('apoi')} {order.installments.months} {t('rate')} × {money(order.installments.rate)}/{t('lună')}
                    </>
                  )}
                </p>
                <div className="demo-note">
                  <AlertTriangle size={18} />
                  <p className="small">
                    <b>{t('Mediu demo.')}</b> {t('În producție, aici clientul este redirecționat către procesatorul de plăți (ex. BT iPay), iar comanda se confirmă pe baza răspunsului acestuia. Acest site nu colectează date de card.')}
                  </p>
                </div>
                {formError && <p className="form-error">{formError}</p>}
                <button className="btn btn-primary btn-lg btn-block" onClick={pay} disabled={busy}>
                  <Lock size={18} /> {busy ? t('Se procesează…') : `${t('Simulează plata')} · ${moneyRON(order.dueNow)}`}
                </button>
                <p className="dim small center with-icon" style={{ justifyContent: 'center' }}>
                  <ShieldCheck size={14} /> {t('Plata este procesată securizat de BT iPay')}
                </p>
              </div>
            ) : (
              <form onSubmit={createOrder} noValidate className={expired ? 'is-disabled' : ''}>
                <ExpressButtons disabled={expired || !q} onPick={setWallet} />
                {/* Pas 1 */}
                <section className="co-step">
                  <h2 className="h4">
                    <span className="step-num">1</span> {t('Cum vrei să cumperi?')}
                  </h2>
                  <div className="seg">
                    <button type="button" className={mode === 'account' ? 'is-on' : ''} onClick={() => setMode('account')}>
                      {t('Cumpără cu cont')}
                    </button>
                    <button type="button" className={mode === 'guest' ? 'is-on' : ''} onClick={() => setMode('guest')}>
                      {t('Cumpără fără cont')}
                    </button>
                  </div>
                  {mode === 'account' &&
                    (user ? (
                      <div className="user-pill">
                        <UserCheck size={20} />
                        <span>
                          {t('Cumperi ca')} <b>{user.firstName} {user.lastName}</b> · {user.email}
                        </span>
                      </div>
                    ) : (
                      <div className="inline-login">
                        <div className="form-grid">
                          <Field label="Email">
                            <input type="email" value={loginForm.email} onChange={(e) => setLoginForm((f) => ({ ...f, email: e.target.value }))} autoComplete="email" />
                          </Field>
                          <Field label={t('Parolă')}>
                            <input type="password" value={loginForm.password} onChange={(e) => setLoginForm((f) => ({ ...f, password: e.target.value }))} autoComplete="current-password" />
                          </Field>
                        </div>
                        {loginForm.error && <p className="form-error">{loginForm.error}</p>}
                        <div className="row-between">
                          <span className="small muted">
                            {t('Nu ai cont?')} <Link to="/auth?mode=register&next=/checkout">{t('Creează cont')}</Link>
                          </span>
                          <button type="button" className="btn btn-glass btn-sm" onClick={doLogin} disabled={loginForm.loading}>
                            {loginForm.loading ? t('Se verifică…') : t('Intră în cont')}
                          </button>
                        </div>
                      </div>
                    ))}
                </section>

                {/* Pas 2 */}
                <section className="co-step">
                  <h2 className="h4">
                    <span className="step-num">2</span> {t('Detalii contact')}
                  </h2>
                  <p className="dim small">{t('Biletele ajung pe adresa de email de mai jos.')}</p>
                  <div className="form-grid">
                    <Field label="Email" error={errors.email} className="span-2">
                      <input type="email" value={c.email} onChange={(e) => setField('email')(e.target.value)} autoComplete="email" />
                    </Field>
                    <Field label={t('Prenume')} error={errors.firstName}>
                      <input value={c.firstName} onChange={(e) => setField('firstName')(e.target.value)} autoComplete="given-name" />
                    </Field>
                    <Field label={t('Nume')} error={errors.lastName}>
                      <input value={c.lastName} onChange={(e) => setField('lastName')(e.target.value)} autoComplete="family-name" />
                    </Field>
                    <Field label={t('Telefon')} error={errors.phone} className="span-2">
                      <PhoneInput dial={c.dial} phone={c.phone} onDial={setField('dial')} onPhone={setField('phone')} invalid={errors.phone} />
                    </Field>
                    <Field label={t('Țară')} error={errors.country}>
                      <select value={c.country} onChange={(e) => setField('country')(e.target.value)} autoComplete="country-name">
                        {COUNTRIES.map((x) => (
                          <option key={x} value={x}>{t(x)}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('Oraș')} error={errors.city}>
                      <input value={c.city} onChange={(e) => setField('city')(e.target.value)} autoComplete="address-level2" />
                    </Field>
                    <Field label={t('Județ / Regiune')} error={errors.county} className="span-2">
                      {c.country === 'România' ? (
                        <select value={c.county} onChange={(e) => setField('county')(e.target.value)}>
                          <option value="">{t('Alege județul')}</option>
                          {COUNTIES.map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      ) : (
                        <input value={c.county} onChange={(e) => setField('county')(e.target.value)} autoComplete="address-level1" />
                      )}
                    </Field>
                  </div>
                  <Check checked={billing.company} onChange={(v) => setBilling((b) => ({ ...b, company: v }))}>
                    <span className="with-icon">
                      <Building2 size={15} /> {t('Vreau factură pe firmă')}
                    </span>
                  </Check>
                  {billing.company && (
                    <Field label={t('CUI firmă')} error={errors.cif} hint={t('Datele firmei se preiau automat din registrul ANAF. Factura (și e-Factura) se emite prin Încasăm.')}>
                      <input value={billing.cif} onChange={(e) => setBilling((b) => ({ ...b, cif: e.target.value }))} placeholder="RO12345678" autoComplete="off" />
                    </Field>
                  )}
                </section>

                {/* Pas 3 */}
                {q?.plan && (
                  <section className="co-step">
                    <h2 className="h4">
                      <span className="step-num">3</span> {t('Cum plătești?')}
                    </h2>
                    <div className="pay-options">
                      <label className={`pay-option ${!installments ? 'is-on' : ''}`}>
                        <input type="radio" name="pay" checked={!installments} onChange={() => setInstallments(false)} />
                        <span>
                          <strong>{t('Plată integrală')}</strong>
                          <span className="dim small">{t('Plătești acum {p}', { p: money(q.total) })}</span>
                        </span>
                      </label>
                      <label className={`pay-option ${installments ? 'is-on' : ''}`}>
                        <input type="radio" name="pay" checked={installments} onChange={() => setInstallments(true)} />
                        <span>
                          <strong>{t('În rate')}</strong>
                          <span className="dim small">
                            {t('{p} acum', { p: money(q.plan.down) })}, {t('apoi')} {q.plan.months} × {money(q.plan.rate)}/{t('lună')}
                          </span>
                        </span>
                      </label>
                    </div>
                  </section>
                )}

                <section className="co-step">
                  <h2 className="h4">
                    <span className="step-num">{q?.plan ? 4 : 3}</span> {t('Confirmări')}
                  </h2>
                  <div className="consents">
                    <Check checked={consents.terms} onChange={setConsent('terms')} error={errors.terms}>
                      {t('Accept')} <Link to="/legal/regulament">{t('Regulamentul Oficial al Evenimentului')}</Link> {t('și')}{' '}
                      <Link to="/legal/politica-de-confidentialitate">{t('Politica de confidențialitate')}</Link>. *
                    </Check>
                    <Check checked={consents.operator} onChange={setConsent('operator')} error={errors.operator}>
                      {t('Accept')}{' '}
                      <a href="https://event-platform-systems.ro/terms" target="_blank" rel="noreferrer">
                        {t('Regulamentul operatorului de ticketing')}
                      </a>{' '}
                      {t('și sunt de acord ca datele de contact să fie transmise Organizatorului și Operatorului.')} *
                    </Check>
                    <Check checked={consents.nonRefundable} onChange={setConsent('nonRefundable')} error={errors.nonRefundable}>
                      {t('Am luat la cunoștință că biletele')} <b>{t('NU SE POT RETURNA')}</b> {t('și sunt nerambursabile.')} *
                    </Check>
                    {cart.items.some((i) => i.addonId === 'wallet-topup') && meta?.cashless && (
                      <p className="notice small">
                        {t('Creditul cashless rămas după festival se returnează automat, integral, fără comision NIBIRU, dacă soldul este de cel puțin {p} (taxa procesatorului de plăți pentru o rambursare).', { p: moneyRON(meta.cashless.minimum) })}{' '}
                        {t('Sub acest prag, suma {x}.', { x: t(meta.cashless.belowMinimum) })} {t('Detalii în')} <Link to="/legal/regulament#cashless">{t('Regulament, secțiunea Cashless')}</Link>.
                      </p>
                    )}
                    <Check checked={consents.marketing} onChange={setConsent('marketing')}>
                      {t('Vreau să primesc noutăți și oferte pe email, SMS și WhatsApp. Mă pot dezabona oricând.')}
                    </Check>
                  </div>
                </section>

                {formError && <p className="form-error">{formError}</p>}
                <button className="btn btn-primary btn-lg btn-block" disabled={busy || expired || !q}>
                  <Lock size={18} /> {busy ? t('Se creează comanda…') : t('Continuă la plată')}
                </button>
                <p className="dim small center with-icon" style={{ justifyContent: 'center', marginTop: 12 }}>
                  <ShieldCheck size={14} /> {t('Plata este procesată securizat de BT iPay')}
                </p>
              </form>
            )}
          </div>

          <aside className="checkout-side">
            <div className="summary-card">
              <h2 className="h4">{t('Rezumat comandă')}</h2>
              {order ? (
                order.lines.map((l, i) => (
                  <div key={i} className="sum-line">
                    <span>
                      <strong>{l.title}</strong>
                      <span className="dim small">
                        {t(l.tierName || '')}
                        {l.type === 'event' && ` × ${l.qty}`}
                      </span>
                    </span>
                    <strong>{money(l.total)}</strong>
                  </div>
                ))
              ) : (
                cart.items.map((i) => <CartLine key={i.id} item={i} />)
              )}
              {quote.error && !order && (
                <p className="form-error">
                  {quote.error.message}{' '}
                  {quote.error.fields?.dropId && <Link to={`/drop/${quote.error.fields.dropId}`}>{t('Intră în coadă')}</Link>}
                  {quote.error.fields?.soldOut && <Link to={`/event/${quote.error.fields.slug}#bilete`}>{t('Lista de așteptare')}</Link>}
                </p>
              )}
              {!order && (
                <div className="promo-box">
                  {promo.applied && q?.discount ? (
                    <div className="row-between">
                      <span className="with-icon ok-text">
                        <Tag size={15} /> {q.discount.code} ({q.discount.label})
                      </span>
                      <span className="row-actions">
                        <strong className="ok-text">−{money(q.discount.amount)}</strong>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setPromo({ input: '', applied: null, error: null })} aria-label={t('Elimină codul')}>
                          <X size={14} />
                        </button>
                      </span>
                    </div>
                  ) : (
                    <div className="inline-form">
                      <input value={promo.input} onChange={(e) => setPromo((p) => ({ ...p, input: e.target.value, error: null }))} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), applyPromo())} placeholder={t('Cod promoțional')} aria-label={t('Cod promoțional')} />
                      <button type="button" className="btn btn-glass btn-sm" onClick={applyPromo} disabled={!promo.input.trim()}>
                        {t('Aplică')}
                      </button>
                    </div>
                  )}
                  {promo.error && <span className="field-error">{promo.error}</span>}
                </div>
              )}
              {!order && user && (q?.points || q?.loyalty?.balance > 0) && (
                <div className="points-box">
                  {installments ? (
                    <span className="dim small with-icon">
                      <Sparkles size={14} /> {t('Ai {n} puncte. La plata în rate nu se pot folosi.', { n: q.loyalty?.balance ?? 0 })}
                    </span>
                  ) : q?.loyalty?.points > 0 || q?.points ? (
                    <Check checked={usePoints} onChange={setUsePoints}>
                      <span className="with-icon">
                        <Sparkles size={14} /> {t('Folosește {n} puncte', { n: q.points?.points ?? q.loyalty.points })} <strong className="ok-text">−{money(q.points?.value ?? q.loyalty.value)}</strong>
                      </span>
                      <span className="dim small"> · {t('din {b} disponibile (max. 20% din comandă)', { b: q.loyalty?.balance ?? 0 })}</span>
                    </Check>
                  ) : null}
                </div>
              )}
              {order?.points && (
                <div className="sum-line">
                  <span className="ok-text">{t('{n} puncte de fidelitate', { n: order.points.points })}</span>
                  <strong className="ok-text">−{money(order.points.value)}</strong>
                </div>
              )}
              {order?.discount && (
                <div className="sum-line">
                  <span className="ok-text">{t('Cod')} {order.discount.code}</span>
                  <strong className="ok-text">−{money(order.discount.amount)}</strong>
                </div>
              )}
              <div className="sum-total">
                <span>Total</span>
                <strong className="h3">{moneyRON(order ? order.total : (q?.total ?? cart.subtotal))}</strong>
              </div>
              {currency !== 'RON' && (
                <p className="dim small fx-note">
                  ≈ {money(order ? order.total : (q?.total ?? cart.subtotal))} · {t('Plata se face în lei (RON), la cursul băncii tale. Suma în {c} e orientativă (curs {src} din {d}).', { c: currency, src: fxSource === 'BNR' ? 'BNR' : t('estimat'), d: fxDate || '—' })}
                </p>
              )}
              <div hidden>
              </div>
              {!order && installments && q?.plan && (
                <p className="installment-pill">
                  {t('Plătești acum {p}, restul în {n} rate', { p: moneyRON(q.plan.down), n: q.plan.months })}
                </p>
              )}
              {q?.phase && !order && cart.items.some((i) => i.type === 'promenada') && (
                <p className="dim small">{t('Preț Promenadă: faza „{f}”.', { f: t(q.phase.label) })}</p>
              )}
            </div>
          </aside>
        </div>
      </div>

      {wallet && q && <ExpressSheet wallet={wallet} total={q.total} usePoints={usePoints && !installments} promoCode={promo.applied} merchant={tenant?.name || 'NIBIRU'} onClose={() => setWallet(null)} />}

      {expired && (
        <div className="modal-backdrop">
          <div className="modal modal-sm">
            <div className="modal-body center">
              <span className="empty-icon">
                <Timer size={28} />
              </span>
              <h3 className="h3">{t('Timpul a expirat')}</h3>
              <p className="muted">{t('Rezervarea biletelor a expirat. Biletele sunt încă în coș — poți relua comanda.')}</p>
              <button className="btn btn-primary btn-block" onClick={restart}>
                {t('Reia comanda')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
