// Plată rapidă cu Apple Pay / Google Pay: portofelul dă numele, emailul (și telefonul), deci clientul nu mai completează
// formularul. În demo foaia de plată e simulată; în producție se deschide foaia nativă prin SDK-ul procesatorului
// (BT iPay / Netopia / Stripe), iar serverul primește tokenul de plată în loc de datele cardului.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ScanFace, X } from 'lucide-react';
import { api, currentReferral } from '../lib/api.js';
import { attribution } from '../lib/track.js';
import { useCart } from '../context/CartContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { Field, Check } from './ui.jsx';
import { moneyRON } from '../lib/format.js';
import { t } from '../lib/i18n.js';

const WALLETS = {
  'apple-pay': { label: 'Apple Pay' },
  'google-pay': { label: 'Google Pay' },
};

export function ExpressButtons({ disabled, onPick }) {
  return (
    <div className="express">
      <span className="dim small">{t('Plată rapidă')}</span>
      <div className="express-row">
        {Object.entries(WALLETS).map(([id, w]) => (
          <button key={id} type="button" className={`express-btn is-${id}`} disabled={disabled} onClick={() => onPick(id)} aria-label={w.label}>
            {w.label}
          </button>
        ))}
      </div>
      <span className="express-or">
        <i /> {t('sau completează datele')} <i />
      </span>
    </div>
  );
}

export function ExpressSheet({ wallet, total, usePoints, promoCode, merchant, onClose }) {
  const { user } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const [f, setF] = useState({ firstName: user?.firstName || '', lastName: user?.lastName || '', email: user?.email || '', agree: false, marketing: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const w = WALLETS[wallet];
  const set = (p) => setF((x) => ({ ...x, ...p }));

  const confirm = async () => {
    if (!f.agree) return setErr(t('Bifează acceptul regulamentelor ca să continui.'));
    setBusy(true);
    setErr(null);
    try {
      const o = await api('/orders', {
        method: 'POST',
        body: {
          items: cart.payload,
          express: wallet,
          customer: { email: f.email, firstName: f.firstName, lastName: f.lastName, phone: user?.phone || '' },
          consents: { terms: true, operator: true, nonRefundable: true, marketing: f.marketing },
          usePoints,
          promoCode,
          ref: currentReferral(),
          attribution: attribution(),
        },
      });
      const paid = await api(`/orders/${o.id}/pay`, { method: 'POST', body: { method: wallet } });
      cart.clear();
      navigate(`/comanda/${paid.id}`);
    } catch (x) {
      setErr(x.fields ? `${x.message} ${Object.values(x.fields).filter(Boolean).join(' · ')}` : x.message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`wallet-sheet is-${wallet}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={w.label}>
        <div className="wallet-head">
          <strong>{w.label}</strong>
          <button className="icon-btn icon-btn-sm" onClick={onClose} aria-label={t('Închide')}>
            <X size={16} />
          </button>
        </div>
        <div className="wallet-rows">
          <div>
            <span>{t('Comerciant')}</span>
            <b>{merchant}</b>
          </div>
          <div>
            <span>{t('Card')}</span>
            <b>•••• 4242</b>
          </div>
        </div>
        {user ? (
          <div className="wallet-rows">
            <div>
              <span>{t('Contact')}</span>
              <b>
                {f.firstName} {f.lastName} · {f.email}
              </b>
            </div>
          </div>
        ) : (
          <div className="form-grid">
            <Field label={t('Prenume')}>
              <input value={f.firstName} onChange={(e) => set({ firstName: e.target.value })} autoComplete="given-name" />
            </Field>
            <Field label={t('Nume')}>
              <input value={f.lastName} onChange={(e) => set({ lastName: e.target.value })} autoComplete="family-name" />
            </Field>
            <Field label="Email" className="span-2">
              <input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} autoComplete="email" />
            </Field>
          </div>
        )}
        <Check checked={f.agree} onChange={(v) => set({ agree: v })}>
          {t('Accept regulamentele evenimentului și ale operatorului de ticketing; biletele nu se returnează.')}
        </Check>
        <Check checked={f.marketing} onChange={(v) => set({ marketing: v })}>
          {t('Vreau noutăți și oferte de la organizator.')}
        </Check>
        <div className="wallet-total">
          <span>{t('Total')}</span>
          <b>{moneyRON(total)}</b>
        </div>
        {err && <p className="form-error">{err}</p>}
        <button className="btn btn-block wallet-pay" onClick={confirm} disabled={busy}>
          {busy ? t('Se procesează…') : (
            <>
              <ScanFace size={18} /> {t('Confirmă plata')}
            </>
          )}
        </button>
        <p className="dim small center with-icon" style={{ justifyContent: 'center' }}>
          <Lock size={13} /> {t('Demo: foaia de plată e simulată. În producție se deschide cea nativă a telefonului.')}
        </p>
      </div>
    </div>
  );
}
