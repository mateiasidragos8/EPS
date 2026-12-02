// „Login cu NIBIRU” pentru asistenți AI (OAuth 2.1 + PKCE): organizatorul alege magazinul și permisiunile.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Bot, ShieldCheck, Ban, Store } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Loader, Check } from '../components/ui.jsx';

export default function OAuthConsent() {
  const [q] = useSearchParams();
  const loc = useLocation();
  const navigate = useNavigate();
  const { user, ready } = useAuth();
  const [client, setClient] = useState(null);
  const [orgs, setOrgs] = useState(null);
  const [org, setOrg] = useState('');
  const [write, setWrite] = useState(true);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const p = Object.fromEntries(['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'].map((k) => [k, q.get(k) || '']));
  const wantsWrite = p.scope.split(/\s+/).includes('nibiru:write');

  useEffect(() => {
    if (ready && !user) navigate(`/auth?next=${encodeURIComponent(loc.pathname + loc.search)}`, { replace: true });
  }, [ready, user, navigate, loc]);
  useEffect(() => {
    if (!user) return;
    if (p.response_type !== 'code' || !p.client_id || !p.redirect_uri) {
      setErr('Cererea de autorizare e incompletă.');
      return;
    }
    api(`/oauth/client?client_id=${encodeURIComponent(p.client_id)}&redirect_uri=${encodeURIComponent(p.redirect_uri)}`).then(setClient).catch((e) => setErr(e.message));
    api('/org/me')
      .then((list) => {
        const ok = list.filter((o) => ['owner', 'manager'].includes(o.role));
        setOrgs(ok);
        setOrg(ok[0]?.slug || '');
      })
      .catch(() => setOrgs([]));
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const decide = async (decision) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api('/oauth/authorize', { method: 'POST', body: { ...p, org, decision, allowWrite: write } });
      window.location.href = r.redirect;
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  if (!user) return <Loader />;
  if (err && !client)
    return (
      <div className="page container narrow">
        <div className="confirm-card">
          <Ban size={36} />
          <h1 className="h3">Nu putem continua</h1>
          <p className="muted">{err}</p>
        </div>
      </div>
    );
  if (!client || !orgs) return <Loader />;

  return (
    <div className="page container narrow">
      <div className="confirm-card oauth-card">
        <span className="empty-icon">
          <Bot size={28} />
        </span>
        <h1 className="h3">{client.name} vrea acces la magazinul tău</h1>
        <p className="muted small">
          După aprobare, asistentul rulează în {client.name} și folosește instrumentele NIBIRU pentru magazinul ales. Te întorci la {client.redirectHost}.
        </p>
        {!orgs.length ? (
          <p className="form-error">Contul tău nu e proprietar sau manager la niciun magazin.</p>
        ) : (
          <>
            <div className="oauth-orgs">
              {orgs.map((o) => (
                <label key={o.slug} className={`oauth-org ${org === o.slug ? 'is-on' : ''}`}>
                  <input type="radio" name="org" checked={org === o.slug} onChange={() => setOrg(o.slug)} />
                  <span>
                    <Store size={16} /> <strong>{o.name}</strong> <span className="dim small">· {o.roleName}</span>
                  </span>
                </label>
              ))}
            </div>
            <ul className="ai-rules small">
              <li>
                <ShieldCheck size={14} /> Citește evenimentele, vânzările, decontul și date agregate despre public (fără emailuri sau telefoane).
              </li>
              {wantsWrite && (
                <li>
                  <Check checked={write} onChange={setWrite}>
                    Poate crea ciorne: evenimente și turnee nepublicate, faze de preț, coduri promo și campanii netrimise.
                  </Check>
                </li>
              )}
              <li>
                <Ban size={14} /> Nu poate publica, trimite mesaje, anula sau rambursa: le faci tu, din portal.
              </li>
            </ul>
            {err && <p className="form-error">{err}</p>}
            <div className="btn-row">
              <button className="btn btn-primary" disabled={busy || !org} onClick={() => decide('approve')}>
                Permite accesul
              </button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => decide('deny')}>
                Refuză
              </button>
            </div>
            <p className="dim small">Poți revoca oricând conexiunea din portal → Asistent AI.</p>
          </>
        )}
      </div>
    </div>
  );
}
