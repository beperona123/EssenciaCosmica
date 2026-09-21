export type OtpPurpose = 'register' | 'password-reset' | 'admin-mfa';

interface OtpCopyEntry {
  subject: string;
  title: string;
  previewText: string;
  introText: string;
}

export const OTP_COPY: Record<OtpPurpose, OtpCopyEntry> = {
  register: {
    subject: 'Código de Acesso - Criação de Conta',
    title: 'Criação de Conta',
    previewText: 'Use o código abaixo para confirmar a criação da sua conta.',
    introText:
      'Recebemos uma solicitação para criar sua conta na Essência Cósmica. Utilize o código abaixo para confirmar seu cadastro:',
  },
  'password-reset': {
    subject: 'Código de Acesso - Redefinição de Senha',
    title: 'Redefinição de Senha',
    previewText: 'Use o código abaixo para redefinir sua senha.',
    introText:
      'Recebemos uma solicitação para redefinir a senha da sua conta. Utilize o código abaixo para continuar:',
  },
  'admin-mfa': {
    subject: 'Código de Acesso - Login Administrativo',
    title: 'Verificação de Login',
    previewText: 'Use o código abaixo para confirmar o login administrativo.',
    introText:
      'Detectamos uma tentativa de login administrativo em sua conta. Utilize o código abaixo para confirmar sua identidade:',
  },
};
