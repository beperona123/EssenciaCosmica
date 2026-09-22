import { ProfilePage } from '@/features/profile/pages/ProfilePage';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Meu Perfil | Essência Cósmica',
  description: 'Gerencie seus dados pessoais, endereços e segurança.',
};

export default function Page() {
  return <ProfilePage />;
}
