import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, storage } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!storage.get('nb_token')) {
      setReady(true);
      return;
    }
    api('/auth/me')
      .then(({ user: u }) => setUser(u))
      .catch(() => storage.remove('nb_token'))
      .finally(() => setReady(true));
  }, []);

  const handle = ({ token, user: u }) => {
    storage.set('nb_token', token);
    setUser(u);
    return u;
  };

  const login = useCallback((email, password) => api('/auth/login', { method: 'POST', body: { email, password } }).then(handle), []);
  const register = useCallback((data) => api('/auth/register', { method: 'POST', body: data }).then(handle), []);
  const logout = useCallback(() => {
    storage.remove('nb_token');
    setUser(null);
  }, []);
  const refresh = useCallback(() => api('/auth/me').then(({ user: u }) => setUser(u)).catch(() => {}), []);

  const value = useMemo(() => ({ user, ready, login, register, logout, refresh, setUser }), [user, ready, login, register, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
