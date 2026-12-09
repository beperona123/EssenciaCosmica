"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { apiErrorMessage } from '@/lib/httpError';
import { hasSessionHint } from '@/lib/auth/sessionCookie';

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
  logout: () => Promise<void>;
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

  // Bumped by every explicit login/logout. A read started before one of them is
  // stale and must not be applied (it could undo a logout).
  const sessionGenerationRef = useRef(0);

  const refreshUser = useCallback(async () => {
    const generation = sessionGenerationRef.current;
    const payload = await readSession();
    if (generation === sessionGenerationRef.current) applySession(payload);
  }, [applySession]);

  /**
   * Background session read (mount and D6 re-sync): upgrade only, and dropped if
   * a login/logout happened while it was in flight. Resolves to whether it was
   * still current. A failure is handled by leaving the visitor's state as it
   * is: they stay a guest and the next navigation retries, so the storefront
   * never breaks over a session read.
   */
  const readSessionInBackground = useCallback(() => {
    const generation = sessionGenerationRef.current;
    const isCurrent = () => generation === sessionGenerationRef.current;
    return readSession()
      .then((payload) => {
        if (isCurrent() && payload && typeof payload.userId === 'string') applySession(payload);
      })
      .catch((error: unknown) => {
        console.warn('Session read failed; staying signed out until the next navigation:', error);
      })
      .then(isCurrent);
  }, [applySession]);

  // `session-state-consistency` D6: the proxy silently refreshes an expired
  // session on any navigation, so a signed-out provider re-reads it on pathname change.
  // Keyed by generation: a read made stale by a login/logout is never reused.
  const syncInFlightRef = useRef<{ generation: number; promise: Promise<void> } | null>(null);
  const syncSession = useCallback(() => {
    if (!hasSessionHint()) return Promise.resolve();
    const generation = sessionGenerationRef.current;
    if (syncInFlightRef.current?.generation !== generation) {
      const promise = readSessionInBackground().then(() => {
        if (syncInFlightRef.current?.promise === promise) syncInFlightRef.current = null;
      });
      syncInFlightRef.current = { generation, promise };
    }
    return syncInFlightRef.current!.promise;
  }, [readSessionInBackground]);

  const pathname = usePathname();
  const lastPathnameRef = useRef(pathname);
  useEffect(() => {
    if (pathname === lastPathnameRef.current) return;
    lastPathnameRef.current = pathname;
    if (!user && !isLoading && hasSessionHint()) void syncSession();
  }, [pathname, user, isLoading, syncSession]);

  useEffect(() => {
    const generation = sessionGenerationRef.current;
    if (!hasSessionHint()) {
      void Promise.resolve().then(() => {
        if (generation === sessionGenerationRef.current) setIsLoading(false);
      });
      return;
    }
    // A login started meanwhile owns `isLoading` from then on.
    // Fire and forget: readSessionInBackground never rejects (it catches its own errors).
    void readSessionInBackground().then((isCurrent) => {
      if (isCurrent) setIsLoading(false);
    });
  }, [readSessionInBackground]);

  const isAuthenticated = !!user;

  const login = async (email: string, pass: string) => {
    const generation = ++sessionGenerationRef.current;
    setIsLoading(true);
    try {
      const { httpClient: axios } = await import('@/lib/httpClient');
      await axios.post('/api/auth/login', { email, password: pass });
      const payload = await readSession();
      // Dropped if a logout (or another login) happened while this was in flight.
      if (generation === sessionGenerationRef.current && payload && typeof payload.userId === 'string') {
        applySession(payload, email);
      }
    } catch (error) {
      setIsLoading(false);
      throw new Error(apiErrorMessage(error, 'Erro no login'));
    }
    setIsLoading(false);
  };

  const logout = async () => {
    sessionGenerationRef.current += 1;
    try {
      const { httpClient: axios } = await import('@/lib/httpClient');
      await axios.post('/api/auth/logout');
    } catch {}
    // Again once the cookies are gone: a read started while the POST was in
    // flight could still have seen them.
    sessionGenerationRef.current += 1;
    setUser(null);
    // A mount read this logout made stale no longer ends loading itself.
    setIsLoading(false);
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
