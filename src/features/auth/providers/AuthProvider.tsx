"use client";

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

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
  // TODO: register, resetPassword, etc.
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    import('@/actions/authActions').then(({ getUserAction }) => {
      getUserAction().then((payload: any) => {
        if (payload && typeof payload.userId === 'string') {
          setUser({ id: payload.userId, firstName: payload.firstName || 'User', email: '', authProvider: payload.authProvider, isProfileComplete: payload.isProfileComplete });
        }
        setIsLoading(false);
      });
    });
  }, []);

  const isAuthenticated = !!user;

  const login = async (email: string, pass: string) => {
    setIsLoading(true);
    try {
      const { default: axios } = await import('axios');
      await axios.post('/api/auth/login', { email, password: pass });
      const { getUserAction } = await import('@/actions/authActions');
      const payload = await getUserAction() as any;
      if (payload && typeof payload.userId === 'string') {
        setUser({ id: payload.userId, firstName: payload.firstName || 'User', email, authProvider: payload.authProvider, isProfileComplete: payload.isProfileComplete });
      }
    } catch (error: any) {
      setIsLoading(false);
      throw new Error(error.response?.data?.error || 'Erro no login');
    }
    setIsLoading(false);
  };

  const logout = async () => {
    try {
      const { default: axios } = await import('axios');
      await axios.post('/api/auth/logout');
    } catch (e) {}
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated, isLoading, login, logout }}>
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
