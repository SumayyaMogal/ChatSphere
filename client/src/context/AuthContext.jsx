import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import api from '../api/client.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('user') || 'null'));
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [booting, setBooting] = useState(Boolean(localStorage.getItem('token')));

  useEffect(() => {
    if (!token) {
      setBooting(false);
      return;
    }
    api
      .get('/auth/me')
      .then((res) => {
        setUser(res.data.user);
        localStorage.setItem('user', JSON.stringify(res.data.user));
      })
      .catch(() => {
        setUser(null);
        setToken(null);
        localStorage.clear();
      })
      .finally(() => setBooting(false));
  }, [token]);

  const saveSession = (payload) => {
    setUser(payload.user);
    setToken(payload.token);
    localStorage.setItem('user', JSON.stringify(payload.user));
    localStorage.setItem('token', payload.token);
  };

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    saveSession(res.data);
  };

  const signup = async (form) => {
    const res = await api.post('/auth/signup/verify', form);
    saveSession(res.data);
  };

  const requestSignupOtp = async (form) => {
    await api.post('/auth/signup/request-otp', form);
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Local cleanup still wins if the request fails.
    }
    setUser(null);
    setToken(null);
    localStorage.clear();
  };

  const value = useMemo(
    () => ({ user, token, booting, login, signup, requestSignupOtp, logout }),
    [user, token, booting]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
