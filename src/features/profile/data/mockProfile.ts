import { PersonalInfoData, AddressData } from '../schemas/profile.schema';

export const mockPersonalInfo: PersonalInfoData = {
  firstName: 'João',
  lastName: 'Silva',
  cpf: '123.456.789-00',
  phone: '(11) 98765-4321',
  email: 'joao.silva@example.com',
};

export const mockAddresses: AddressData[] = [
  {
    id: '1',
    zipCode: '01001-000',
    street: 'Praça da Sé',
    number: '1',
    complement: 'Lado ímpar',
    neighborhood: 'Sé',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  },
  {
    id: '2',
    zipCode: '04538-133',
    street: 'Av. Brigadeiro Faria Lima',
    number: '3477',
    complement: '18º Andar',
    neighborhood: 'Itaim Bibi',
    city: 'São Paulo',
    state: 'SP',
    isMain: false,
  },
];
