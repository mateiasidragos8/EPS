import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MailX, CheckCircle2 } from 'lucide-react';
import { api } from '../../lib/api.js';

export default function Unsubscribe() {
  const { token } = useParams();
  const [state, setState] = useState({ done: null, error: null, busy: false });
  const confirm = async () => {
    setState({ done: null, error: null, busy: true });
    try {
      const r = await api(`/unsubscribe/${token}`, { method: 'POST' });
      setState({ done: r.email, error: null, busy: false });
    } catch (e) {
      setState({ done: null, error: e.message, busy: false });
    }
  };
  return (
    <div className="page container narrow">
      <div className="confirm-card">
        {state.done ? (
          <>
            <CheckCircle2 size={44} className="ok-text" />
            <h1 className="h2">Te-ai dezabonat</h1>
            <p className="muted">{state.done} nu mai primește mesaje de marketing. Biletele, facturile și mesajele despre comenzile tale vin în continuare.</p>
            <Link to="/" className="btn btn-glass">
              Înapoi pe site
            </Link>
          </>
        ) : (
          <>
            <MailX size={44} />
            <h1 className="h2">Dezabonare</h1>
            <p className="muted">Nu vei mai primi oferte și noutăți pe email, SMS sau WhatsApp. Mesajele despre comenzile tale (bilete, facturi) nu sunt afectate.</p>
            <button className="btn btn-primary btn-lg btn-block" onClick={confirm} disabled={state.busy}>
              Confirmă dezabonarea
            </button>
            {state.error && <p className="form-error">{state.error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
