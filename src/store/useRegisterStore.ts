import { create } from 'zustand';

interface RegisterState {
  email: string;
  code: string;
  firstName: string;
  lastName: string;
  cpf: string;
  phone: string;
  street: string;
  number: string;
  neighborhood: string;
  complement: string;
  cep: string;
  updateState: (updates: Partial<RegisterState>) => void;
  clearState: () => void;
}

const initialState = {
  email: '',
  code: '',
  firstName: '',
  lastName: '',
  cpf: '',
  phone: '',
  street: '',
  number: '',
  neighborhood: '',
  complement: '',
  cep: '',
};

export const useRegisterStore = create<RegisterState>((set) => ({
  ...initialState,
  updateState: (updates) => set((state) => ({ ...state, ...updates })),
  clearState: () => set(initialState),
}));
