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
  // Relê as claims do cookie accessToken; chamar após server action que reemite o cookie antes de router.push
  refreshUser: () => Promise<void>;
  // Relê sessão silenciosamente renovada pelo proxy; apenas faz upgrade de convidado para autenticado, compartilhando leituras concorrentes
  syncSession: () => Promise<void>;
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

  // Incrementado em cada login/logout explícito para descartar leituras em voo obsoletas (evita desfazer logout)
  const sessionGenerationRef = useRef(0);

  const refreshUser = useCallback(async () => {
    const generation = sessionGenerationRef.current;
    const payload = await readSession();
    if (generation === sessionGenerationRef.current) applySession(payload);
  }, [applySession]);

  // Leitura em segundo plano apenas para upgrade; falhas mantêm convidado para nunca quebrar a vitrine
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

  // Re-sincroniza ao trocar de rota caso o proxy tenha renovado sessão expirada; indexado por geração para descartar leitura obsoleta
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
    // Se um login iniciou no meio, ele assume o controle de isLoading; readSessionInBackground nunca rejeita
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
      // Descarta se houve logout ou outro login enquanto esta leitura estava em voo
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
    // Incrementa novamente após remover cookies para invalidar leituras iniciadas durante o POST
    sessionGenerationRef.current += 1;
    setUser(null);
    // Garante saída do loading caso a leitura de montagem tenha ficado obsoleta por este logout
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

// Igual a useAuth, mas retorna undefined fora de AuthProvider em vez de lançar erro
export const useOptionalAuth = () => useContext(AuthContext);
