import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { Language, StaffUser } from '../types/mow';
import { apiFetch, setAuthToken } from '../lib/api';

interface AuthContextValue {
  staff: StaffUser | null;
  language: Language;
  setLanguage: (lang: Language) => void;
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;
  loginSuccess: (token: string, user: StaffUser) => void;
  logout: () => void;
  hasPermission: (perm: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [staff, setStaff] = useState<StaffUser | null>(null);
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('mow_lang') : null;
    return saved === 'ta' ? 'ta' : 'en';
  });
  const [isLocked, setIsLocked] = useState(false);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem('mow_lang', lang);
    } catch {
      // ignore
    }
  };

  const loginSuccess = useCallback((token: string, user: StaffUser) => {
    setAuthToken(token);
    setStaff(user);
    setIsLocked(false);
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setStaff(null);
    setIsLocked(false);
  }, []);

  const hasPermission = useCallback(
    (perm: string) => {
      if (!staff) return false;
      if (staff.roleName === 'owner') return true;
      return staff.permissions.includes(perm);
    },
    [staff]
  );

  // Idle auto-lock check (30 min inactivity)
  useEffect(() => {
    if (!staff || isLocked) return;
    let timer = window.setTimeout(() => setIsLocked(true), 30 * 60 * 1000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIsLocked(true), 30 * 60 * 1000);
    };
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [staff, isLocked]);

  // Verify token health if present
  useEffect(() => {
    if (!staff) return;
    apiFetch('/api/auth/me').catch(() => logout());
  }, [staff, logout]);

  return (
    <AuthContext.Provider
      value={{
        staff,
        language,
        setLanguage,
        isLocked,
        setIsLocked,
        loginSuccess,
        logout,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
