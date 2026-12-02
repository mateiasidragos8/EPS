import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';

// Conturile de test vin de la server (/api/demo/accounts) și apar doar când serverul rulează în modul demo.
let cache = null;
const loadDemo = () => (cache ??= api('/demo/accounts').catch(() => null));

export function useDemoAccounts() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let on = true;
    loadDemo().then((d) => on && setData(d));
    return () => {
      on = false;
    };
  }, []);
  return data;
}

/** Unde ajunge fiecare rol după logare */
export function demoDestination(account, tenant = 'galaxia') {
  switch (account.role) {
    case 'owner':
    case 'manager':
      return '/organizator';
    case 'cashier':
      return `/organizator/casa?org=${tenant}`;
    case 'scanner':
      return `/scanner?org=${tenant}`;
    default:
      return '/profil';
  }
}

function CopyText({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="demo-copy"
      title="Copiază"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? 'copiat ✓' : text}
    </button>
  );
}

/**
 * Listă de conturi de test cu logare dintr-un click.
 * roles: filtrează după rol (ex. ['owner', 'manager']); 'buyer' = conturile fără rol de organizator.
 * onBeforeLogin(dest): pagina gazdă poate prelua navigarea (ex. pagina de login, care are propriul redirect).
 */
export default function DemoAccounts({ roles, title = 'Conturi de test', intro, onBeforeLogin, prefer }) {
  const data = useDemoAccounts();
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  if (!data?.accounts?.length) return null;

  let list = data.accounts.filter((a) => !roles || roles.includes(a.role ?? 'buyer'));
  if (prefer) list = [...list.filter((a) => prefer.includes(a.role ?? 'buyer')), ...list.filter((a) => !prefer.includes(a.role ?? 'buyer'))];
  if (!list.length) return null;

  async function enter(a) {
    setBusy(a.email);
    setError(null);
    const dest = demoDestination(a, data.tenant);
    try {
      onBeforeLogin?.(dest);
      if (user?.email !== a.email) await login(a.email, data.password);
      if (!onBeforeLogin) navigate(dest);
    } catch (e) {
      setError(e.message || 'Logarea a eșuat.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="demo-accounts" role="region" aria-label={title}>
      <div className="demo-accounts-head">
        <span className="demo-badge">DEMO</span>
        <strong>{title}</strong>
      </div>
      {intro ? <p className="demo-intro">{intro}</p> : null}
      <p className="demo-intro">
        Parola pentru toate: <CopyText text={data.password} />
      </p>
      <ul className="demo-list">
        {list.map((a) => (
          <li key={a.email} className="demo-row">
            <div className="demo-who">
              <span className="demo-label">{a.label}</span>
              <CopyText text={a.email} />
              {a.hint ? <span className="demo-hint">{a.hint}</span> : null}
            </div>
            <button type="button" className="btn btn-primary btn-sm demo-enter" disabled={busy !== null} onClick={() => enter(a)}>
              {busy === a.email ? 'Se intră…' : user?.email === a.email ? 'Continuă' : 'Intră'}
            </button>
          </li>
        ))}
      </ul>
      {error ? <p className="demo-error">{error}</p> : null}
    </div>
  );
}

/** Cheia de personal pentru panoul de administrare și scannerul general */
export function DemoAdminKey({ onUse }) {
  const data = useDemoAccounts();
  if (!data?.adminKey) return null;
  return (
    <div className="demo-accounts">
      <div className="demo-accounts-head">
        <span className="demo-badge">DEMO</span>
        <strong>Cheie personal platformă</strong>
      </div>
      <div className="demo-row">
        <div className="demo-who">
          <span className="demo-label">Administrator NIBIRU</span>
          <CopyText text={data.adminKey} />
          <span className="demo-hint">Panou admin, decontări, scanner pe toate porțile</span>
        </div>
        <button type="button" className="btn btn-primary btn-sm demo-enter" onClick={() => onUse(data.adminKey)}>
          Folosește cheia
        </button>
      </div>
    </div>
  );
}
