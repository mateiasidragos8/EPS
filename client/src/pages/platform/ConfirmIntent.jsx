import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, CreditCard, ShieldCheck } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Loader, ErrorState } from '../../components/ui.jsx';
import { money } from '../../lib/format.js';

/** Pagina deschisă pe telefon (din QR-ul afișat de asistent) pentru confirmarea plății. */
export default function ConfirmIntent() {
  const { id } = useParams();
  const { user, ready } = useAuth();
  const { data: intent, loading, error } = useApi(user ? `/intents/${id}` : null);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  if (!ready || loading) return <Loader />;
  if (!user)
    return (
      <div className="page container narrow">
        <div className="empty-state" style={{ marginTop: 80 }}>
          <h1 className="h3">Confirmă comanda</h1>
          <p className="muted">Intră în cont pe acest telefon ca să confirmi.</p>
          <Link to={`/auth?next=/confirma/${id}`} className="btn btn-primary">
            Intră în cont
          </Link>
        </div>
      </div>
    );
  if (error) return <div className="page container"><ErrorState error={error} /></div>;

  const confirm = async () => {
    setBusy(true);
    setErr(null);
    try {
      setResult(await api(`/intents/${id}/confirm`, { method: 'POST' }));
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page container narrow">
      <div className="confirm-card">
        {result || intent.status === 'confirmed' ? (
          <>
            <CheckCircle2 size={48} className="ok-text" />
            <h1 className="h2">Plătit!</h1>
            <p className="muted">Biletele sunt în contul tău.</p>
            <Link to={`/comanda/${result?.orderId || intent.orderId}`} className="btn btn-primary btn-lg btn-block">
              Vezi biletele
            </Link>
          </>
        ) : intent.status !== 'pending' ? (
          <>
            <h1 className="h3">Comanda nu mai este activă</h1>
            <p className="muted">Cere asistentului să o pregătească din nou.</p>
          </>
        ) : (
          <>
            <span className="eyebrow">Pregătit de asistent</span>
            <h1 className="h2">{intent.title}</h1>
            <p className="muted">
              {intent.qty} × {intent.tierName}
            </p>
            <strong className="wallet-balance">{money(intent.total)}</strong>
            {user.savedCard ? (
              <button className="btn btn-primary btn-lg btn-block" onClick={confirm} disabled={busy}>
                <CreditCard size={18} /> Confirmă cu {user.savedCard.brand} •••• {user.savedCard.last4}
              </button>
            ) : (
              <Link to="/profil#card" className="btn btn-primary btn-lg btn-block">
                Adaugă un card
              </Link>
            )}
            <p className="dim small with-icon" style={{ justifyContent: 'center' }}>
              <ShieldCheck size={14} /> Expiră la {new Date(intent.expiresAt).toLocaleTimeString('ro-RO')}
            </p>
          </>
        )}
        {err && <p className="form-error">{err}</p>}
      </div>
    </div>
  );
}
