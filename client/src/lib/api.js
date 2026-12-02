import { useCallback, useEffect, useState } from 'react';
import { tenantSlug } from './tenant.js';
import { t } from './i18n.js';

export const storage = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage indisponibil */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage indisponibil */
    }
  },
};

export class ApiError extends Error {
  constructor(message, status, fields, data = null) {
    super(message);
    this.status = status;
    this.fields = fields || {};
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, headers: extra = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extra };
  const token = storage.get('nb_token');
  if (token) headers.Authorization = `Bearer ${token}`;
  const tenant = tenantSlug();
  if (tenant) headers['x-tenant'] = tenant;
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(t('Nu ne putem conecta la server. Verifică conexiunea.'), 0);
  }
  const data = await res.json().catch(() => ({}));
  // mesajele serverului sunt în română; cele fixe au traducere în dicționar
  if (!res.ok) throw new ApiError(t(data.error || 'A apărut o eroare.'), res.status, data.fields && Object.fromEntries(Object.entries(data.fields).map(([k, v]) => [k, typeof v === 'string' ? t(v) : v])), data);
  return data;
}

/** Hook simplu pentru GET-uri, cu `reload()`. */
export function useApi(path) {
  const [state, setState] = useState({ data: null, loading: Boolean(path), error: null });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!path) {
      setState({ data: null, loading: false, error: null });
      return undefined;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path)
      .then((data) => alive && setState({ data, loading: false, error: null }))
      .catch((error) => alive && setState({ data: null, loading: false, error }));
    return () => {
      alive = false;
    };
  }, [path, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, reload, setData: (data) => setState((s) => ({ ...s, data })) };
}

// ------------------------------------------------------------------ Fan Ambassador: atribuire 30 de zile
export function captureReferral() {
  try {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (!ref) return;
    let visitor = storage.get('nb_visitor');
    if (!visitor) {
      visitor = crypto.randomUUID();
      storage.set('nb_visitor', visitor);
    }
    storage.set('nb_ref', { code: ref, until: Date.now() + 30 * 86_400_000 });
    api('/ambassador/click', { method: 'POST', body: { code: ref, visitor, path: window.location.pathname } }).catch(() => {});
  } catch {
    /* ignorat */
  }
}

export function currentReferral() {
  const r = storage.get('nb_ref');
  return r && r.until > Date.now() ? r.code : null;
}
