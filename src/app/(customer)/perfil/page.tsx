import { redirect } from 'next/navigation';

/** `/perfil` opens on "Dados pessoais" (profile "Each profile section has its own URL"). */
export default function Page() {
  redirect('/perfil/dados');
}
