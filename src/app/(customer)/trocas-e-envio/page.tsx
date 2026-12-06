import React from 'react';
import { Metadata } from 'next';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { CONTACT_EMAIL } from '@/lib/constants/contact';

export const metadata: Metadata = {
  title: 'Trocas e Devoluções | Essência Cósmica',
  description: 'Nossa política de trocas e devoluções simplificada.',
};

export default function ReturnsPolicyPage() {
  return (
    <>
      <PublicHeader animateIntro={false} />
      <main className="min-h-screen bg-surface selection:bg-primary selection:text-on-primary">
        <article className="max-w-3xl mx-auto px-6 pt-32 pb-24 sm:pt-40 sm:pb-32 lg:px-8">
          <header className="mb-16 border-b border-outline pb-8">
          <p className="text-sm font-mono uppercase tracking-[0.2em] text-umber mb-4 font-bold">
            Compromisso de Transparência
          </p>
          <h1 className="font-headline text-4xl sm:text-6xl tracking-tight text-umber mb-6 font-bold">
            Trocas e<br />
            <span className="italic font-light text-secondaryContainer">Devoluções</span>
          </h1>
          <p className="text-xl font-body text-umber leading-relaxed max-w-2xl font-medium">
            Na Essência Cósmica, nós valorizamos muito a sua satisfação. Queremos que sua experiência seja mágica, mas se algo não saiu como esperado, não se preocupe! Nossas regras são baseadas no Código de Defesa do Consumidor (Lei nº 8.078/1990) e na lei do E-commerce (Decreto nº 7.962/2013) para garantir os seus direitos de forma simples e transparente.
          </p>
        </header>

        <div className="space-y-16">
          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              1.1. Direito de Arrependimento (Desistência)
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Se você comprou e se arrependeu, tudo bem! Nos exatos termos do <strong className="text-umber font-semibold">Art. 49 do CDC</strong>, você tem até <strong className="text-umber font-semibold">7 dias corridos</strong> após o recebimento do pedido para pedir a devolução, sem precisar se justificar.
              </p>
              <ul className="space-y-4 my-6 list-none pl-0">
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Como pedir:</strong> Envie um e-mail para <a href={`mailto:${CONTACT_EMAIL}`} className="text-secondaryContainer underline decoration-primary/30 underline-offset-4 hover:decoration-primary transition-colors">{CONTACT_EMAIL}</a>. Nós responderemos rapidamente confirmando o recebimento (conforme exige o <strong className="text-umber font-semibold">Art. 5º, § 4º do Decreto nº 7.962/2013</strong>) e enviando o passo a passo.</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Como o produto deve estar:</strong> Ele precisa estar sem sinais de uso e acompanhado da Nota Fiscal. Por questões de saúde e higiene (já que vendemos cosméticos e produtos líquidos), o lacre de segurança do próprio frasco/produto não pode ter sido rompido. <strong className="text-umber font-semibold">Importante:</strong> abrir a caixa de papelão de envio dos Correios não tem problema nenhum!</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Custos e Reembolso:</strong> O frete de devolução é por nossa conta. Assim que o produto chegar aqui e verificarmos que está tudo certinho, faremos o <strong className="text-umber font-semibold">reembolso total</strong> (incluindo o frete que você pagou na compra) em até 5 dias úteis, usando a mesma forma de pagamento da compra.</span>
                </li>
              </ul>
            </div>
          </section>

          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              1.2. Produto com Defeito ou Avariado
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                O produto chegou quebrado, vazando ou com defeito? Conforme os prazos do <strong className="text-umber font-semibold">Art. 26 do CDC</strong>, você tem 30 dias de garantia para produtos perecíveis (como velas e fragrâncias) e 90 dias para bens duráveis (acessórios).
              </p>
              <ul className="space-y-4 my-6 list-none pl-0">
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">O que fazer:</strong> Mande um e-mail para <a href={`mailto:${CONTACT_EMAIL}`} className="text-secondaryContainer underline decoration-primary/30 underline-offset-4 hover:decoration-primary transition-colors">{CONTACT_EMAIL}</a>. Para resolvermos tudo o mais rápido possível, anexe <strong className="text-umber font-semibold">fotos ou vídeos</strong> mostrando o dano. Assim, na maioria das vezes, você nem precisa se dar ao trabalho de ir aos Correios para nos devolver produtos vazados ou quebrados.</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Suas Opções:</strong> Confirmado o problema, você escolhe o que prefere (conforme as opções do <strong className="text-umber font-semibold">Art. 18 do CDC</strong>):
                    <ol className="mt-3 space-y-2 list-decimal list-inside pl-4 text-umber font-medium">
                      <li>Receber um produto novo igualzinho (se tivermos em estoque), com frete por nossa conta;</li>
                      <li>O reembolso total (produto + frete);</li>
                      <li>Um desconto proporcional, caso queira ficar com o produto mesmo com a avaria (se for seguro).</li>
                    </ol>
                  </span>
                </li>
              </ul>
            </div>
          </section>
        </div>
      </article>
      </main>
    </>
  );
}
