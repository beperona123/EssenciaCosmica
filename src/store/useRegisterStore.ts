import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

interface RegisterState {
  email: string;
  code: string;
  registerToken: string;
  firstName: string;
  lastName: string;
  cpf: string;
  phone: string;
  street: string;
  number: string;
  neighborhood: string;
  complement: string;
  cep: string;
  city: string;
  state: string;
  updateState: (updates: Partial<RegisterState>) => void;
  clearState: () => void;
}

const initialState = {
  email: '',
  code: '',
  registerToken: '',
  firstName: '',
  lastName: '',
  cpf: '',
  phone: '',
  street: '',
  number: '',
  neighborhood: '',
  complement: '',
  cep: '',
  city: '',
  state: '',
};

export const useRegisterStore = create<RegisterState>()(
  persist(
    (set) => ({
      ...initialState,
      updateState: (updates) => set((state) => ({ ...state, ...updates })),
      clearState: () => set(initialState),
    }),
    {
      name: 'register-storage',
      storage: createJSONStorage(() =>
        typeof window !== 'undefined' ? window.sessionStorage : {
          getItem: () => null,
          setItem: () => {},
          removeItem: () => {},
        }
      ),
    }
  )
);
