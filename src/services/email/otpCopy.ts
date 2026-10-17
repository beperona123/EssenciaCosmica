export type OtpPurpose = 'register' | 'password-reset' | 'admin-mfa' | 'email-change';

interface OtpCopyEntry {
  subject: string;
  title: string;
  previewText: string;
  introText: string;
  /** What to do if the reader did not ask for this code. */
  securityText: string;
}

/** Access-code emails: direct, no ritual language, no emoji (docs/brand-voice.md §6–7). */
export const OTP_COPY: Record<OtpPurpose, OtpCopyEntry> = {
  register: {
    subject: 'Seu código para criar a conta',
    title: 'Criar conta',
    previewText: 'Use este código para confirmar a criação da sua conta.',
    introText: 'Recebemos um pedido para criar sua conta na Essência Cósmica com este e-mail. Digite o código abaixo para confirmar:',
    securityText: 'Se você não pediu este código, pode ignorar este e-mail. Nenhuma conta é criada sem ele.',
  },
  'password-reset': {
    subject: 'Seu código para redefinir a senha',
    title: 'Redefinir senha',
    previewText: 'Use este código para redefinir sua senha.',
    introText: 'Recebemos um pedido para redefinir a senha da sua conta. Digite o código abaixo para continuar:',
    securityText: 'Se você não pediu este código, pode ignorar este e-mail. Sua senha continua a mesma.',
  },
  'admin-mfa': {
    subject: 'Seu código de login administrativo',
    title: 'Login administrativo',
    previewText: 'Use este código para confirmar o login administrativo.',
    introText: 'Para entrar no painel administrativo, digite o código abaixo:',
    securityText: 'Se não foi você que tentou entrar, alguém sabe a sua senha: troque a senha de administrador agora. Sem este código, ninguém entra no painel.',
  },
  'email-change': {
    subject: 'Seu código para confirmar o novo e-mail',
    title: 'Confirmar novo e-mail',
    previewText: 'Use este código para confirmar o novo e-mail da sua conta.',
    introText: 'Recebemos um pedido para usar este endereço como o novo e-mail da sua conta na Essência Cósmica. Digite o código abaixo para confirmar:',
    securityText: 'Se você não pediu este código, pode ignorar este e-mail. O e-mail da sua conta continua o mesmo.',
  },
};
