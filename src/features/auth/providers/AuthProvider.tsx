"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { apiErrorMessage } from '@/lib/httpError';

interface User {
  id: string;
  firstName: string;
  email: string;
  authProvider?: string;
  isProfileComplete?: boolean;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, pass: string) => Promise<void>;
  logout: () => void;
  // Re-reads the current accessToken cookie's claims (userId/isProfileComplete/…)
  // into context. `user` is otherwise only ever set once on mount — a
  // server action that reissues the cookie (e.g. `completeProfileAction`)
  // does not by itself update this in-memory state, since a client-side
  // `router.push` doesn't remount the provider. Call this before navigating
  // away from a page that just changed the session's claims.
  refreshUser: () => Promise<void>;
  // Re-reads the session for a signed-out visitor after a navigation the proxy
  // may have silently refreshed (`session-state-consistency` D6). Only ever
  // signs in, never out; never rejects; concurrent calls share one read.
  syncSession: () => Promise<void>;
  // TODO: register, resetPassword, etc.
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

type SessionPayload = Awaited<ReturnType<typeof import('@/actions/authActions').getUserAction>>;

const readSession = async (): Promise<SessionPayload> => {
  const { getUserAction } = await import('@/actions/authActions');
  return getUserAction();
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySession = useCallback((payload: SessionPayload, email = '') => {
    if (payload && typeof payload.userId === 'string') {
      setUser({ id: payload.userId, firstName: payload.firstName || 'User', email, authProvider: payload.authProvider, isProfileComplete: payload.isProfileComplete });
    } else {
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    applySession(await readSession());
  }, [applySession]);

  // Bumped by every explicit login/logout. A background read started before one
  // of them is stale and must not be applied (it could undo a logout).
  const sessionGenerationRef = useRef(0);

  /**
   * Background session read (mount and D6 re-sync): upgrade only, and dropped if
   * a login/logout happened while it was in flight. A failure is handled by
   * leaving the visitor's state as it is: they stay a guest and the next
   * navigation retries, so the storefront never breaks over a session read.
   */
  const readSessionInBackground = useCallback(() => {
    const generation = sessionGenerationRef.current;
    return readSession()
      .then((payload) => {
        if (generation !== sessionGenerationRef.current) return;
        if (payload && typeof payload.userId === 'string') applySession(payload);
      })
      .catch((error: unknown) => {
        console.warn('Session read failed; staying signed out until the next navigation:', error);
      });
  }, [applySession]);

  // `session-state-consistency` D6: the proxy silently refreshes an expired
  // session on any navigation, so a signed-out provider re-reads it. One read
  // in flight at a time, shared by both triggers (the pathname change below and
  // `TransitionProvider`'s settle).
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const syncSession = useCallback(() => {
    syncInFlightRef.current ??= readSessionInBackground().finally(() => {
      syncInFlightRef.current = null;
    });
    return syncInFlightRef.current;
  }, [readSessionInBackground]);

  const pathname = usePathname();
  const lastPathnameRef = useRef(pathname);
  useEffect(() => {
    if (pathname === lastPathnameRef.current) return;
    lastPathnameRef.current = pathname;
    if (!user && !isLoading) void syncSession();
  }, [pathname, user, isLoading, syncSession]);

  useEffect(() => {
    readSessionInBackground().finally(() => setIsLoading(false));
  }, [readSessionInBackground]);

  const isAuthenticated = !!user;

  const login = async (email: string, pass: string) => {
    sessionGenerationRef.current += 1;
    setIsLoading(true);
    try {
      const { default: axios } = await import('axios');
      await axios.post('/api/auth/login', { email, password: pass });
      const payload = await readSession();
      if (payload && typeof payload.userId === 'string') applySession(payload, email);
    } catch (error) {
      setIsLoading(false);
      throw new Error(apiErrorMessage(error, 'Erro no login'));
    }
    setIsLoading(false);
  };

  const logout = async () => {
    sessionGenerationRef.current += 1;
    try {
      const { default: axios } = await import('axios');
      await axios.post('/api/auth/logout');
    } catch {}
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated, isLoading, login, logout, refreshUser, syncSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

/** Like `useAuth`, but `undefined` outside an `AuthProvider` instead of throwing. */
export const useOptionalAuth = () => useContext(AuthContext);
