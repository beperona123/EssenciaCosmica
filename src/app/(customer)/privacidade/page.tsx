import React from 'react';
import { Metadata } from 'next';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { CONTACT_EMAIL } from '@/lib/constants/contact';

export const metadata: Metadata = {
  title: 'Política de Privacidade e Cookies | Essência Cósmica',
  description: 'Como protegemos seus dados com base na LGPD.',
};

export default function PrivacyPolicyPage() {
  return (
    <>
      <PublicHeader animateIntro={false} />
      <main className="min-h-screen bg-surface selection:bg-primary selection:text-on-primary">
        <article className="max-w-3xl mx-auto px-6 pt-32 pb-24 sm:pt-40 sm:pb-32 lg:px-8">
          <header className="mb-16 border-b border-outline pb-8">
          <p className="text-sm font-mono uppercase tracking-[0.2em] text-umber mb-4 font-bold">
            Respeito e Proteção (LGPD)
          </p>
          <h1 className="font-headline text-4xl sm:text-6xl tracking-tight text-umber mb-6 font-bold">
            Privacidade e<br />
            <span className="italic font-light text-secondaryContainer">Cookies</span>
          </h1>
          <p className="text-xl font-body text-umber leading-relaxed max-w-2xl font-medium">
            Nós respeitamos a sua privacidade e levamos a sério a proteção dos seus dados, de acordo com a Lei Geral de Proteção de Dados (<strong className="text-umber font-semibold">Lei nº 13.709/2018 - LGPD</strong>).
          </p>
        </header>

        <div className="space-y-16">
          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              2.1. Que dados coletamos e por quê?
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Coletamos os seguintes dados no seu cadastro: Nome, CPF, E-mail, Telefone e Endereço. Eles servem <strong className="text-umber font-semibold">apenas</strong> para podermos processar seu contrato de compra e emitir a nota fiscal (com base no <strong className="text-umber font-semibold">Art. 7º, incisos II e V da LGPD</strong>).
              </p>
              <div className="mt-6 p-6 bg-secondary/30 rounded-2xl border border-outline/50">
                <p className="mb-0 text-umber/90">
                  <strong className="text-secondaryContainer font-bold">Fique tranquilo:</strong> como vendemos produtos esotéricos e ritualísticos, deixamos claro que jamais usaremos seu histórico de compras para fazer classificações, suposições ou criar perfis sobre a sua religião ou crenças pessoais (respeitando a proteção aos dados sensíveis do <strong className="text-umber font-semibold">Art. 11 da LGPD</strong>).
                </p>
              </div>
            </div>
          </section>

          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              2.2. Com quem compartilhamos?
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Só compartilhamos os seus dados com parceiros que são absolutamente essenciais para o seu pedido chegar até você:
              </p>
              <ul className="space-y-4 my-6 list-none pl-0">
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><a href="https://superfrete.com" target="_blank" rel="noopener noreferrer" className="text-secondaryContainer font-semibold hover:underline">SuperFrete</a> e transportadoras: recebem seu endereço para calcular frete e entregar a caixa.</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><a href="https://focusnfe.com.br" target="_blank" rel="noopener noreferrer" className="text-secondaryContainer font-semibold hover:underline">Focus NFe</a>: recebe seus dados cadastrais para podermos emitir a sua Nota Fiscal (exigência do governo).</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><a href="https://abacatepay.com" target="_blank" rel="noopener noreferrer" className="text-secondaryContainer font-semibold hover:underline">AbacatePay</a>: processa os pagamentos via PIX com segurança. Nós não guardamos dados bancários no nosso site.</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span>Se você usar o <a href="https://myaccount.google.com/" target="_blank" rel="noopener noreferrer" className="text-secondaryContainer font-semibold hover:underline">Google</a> para fazer login (Google OAuth), nós só recebemos de lá o seu nome e e-mail autorizados pela plataforma.</span>
                </li>
              </ul>
            </div>
          </section>

          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              2.3. Sobre Cookies (Rastreadores)
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Cookies são pequenos arquivos salvos no seu navegador para fazer o site funcionar melhor. Visando obedecer ao <strong className="text-umber font-semibold">Guia Orientativo de Cookies da ANPD</strong>:
              </p>
              <ul className="space-y-4 my-6 list-none pl-0">
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Cookies Essenciais:</strong> Precisamos deles para o site não quebrar (por exemplo, para não esvaziar seu carrinho). Eles ficam sempre ativos.</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Cookies Analíticos e de Marketing:</strong> Ajudam a gente a entender as visitas e melhorar anúncios. Eles começam <strong className="text-umber font-semibold">desligados</strong> e só funcionam se você clicar em &ldquo;Aceitar tudo&rdquo; (ou ativar Análise em &ldquo;Personalizar&rdquo;) no nosso aviso na página inicial. Você também pode mudar de ideia a qualquer momento!</span>
                </li>
              </ul>
            </div>
          </section>

          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              2.4. Seus Direitos e Retenção de Dados
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Nós guardamos suas Notas Fiscais e registros financeiros por 5 anos porque a lei nos obriga. Outros dados cadastrais podem ser apagados antes disso, se você pedir.
              </p>
              <p className="mb-4">
                Valendo-nos da <strong className="text-umber font-semibold">Resolução CD/ANPD nº 2/2022</strong> (aplicável a empresas do nosso porte), instituímos um canal de comunicação direto para você exercer todos os seus direitos previstos no <strong className="text-umber font-semibold">Art. 18 da LGPD</strong> (como acessar seus dados, corrigir alguma coisa ou pedir para apagá-los). É só mandar um e-mail para <a href={`mailto:${CONTACT_EMAIL}`} className="text-secondaryContainer underline decoration-primary/30 underline-offset-4 hover:decoration-primary transition-colors">{CONTACT_EMAIL}</a>.
              </p>
            </div>
          </section>
        </div>
      </article>
      </main>
    </>
  );
}
