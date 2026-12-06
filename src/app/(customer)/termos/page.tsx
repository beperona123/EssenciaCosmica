import React from 'react';
import { Metadata } from 'next';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { CONTACT_EMAIL } from '@/lib/constants/contact';

export const metadata: Metadata = {
  title: 'Termos e Condições de Uso | Essência Cósmica',
  description: 'Regras de utilização do nosso e-commerce.',
};

export default function TermsPage() {
  return (
    <>
      <PublicHeader animateIntro={false} />
      <main className="min-h-screen bg-surface selection:bg-primary selection:text-on-primary">
        <article className="max-w-3xl mx-auto px-6 pt-32 pb-24 sm:pt-40 sm:pb-32 lg:px-8">
          <header className="mb-16 border-b border-outline pb-8">
          <p className="text-sm font-mono uppercase tracking-[0.2em] text-umber mb-4 font-bold">
            Regras e Boas Práticas
          </p>
          <h1 className="font-headline text-4xl sm:text-6xl tracking-tight text-umber mb-6 font-bold">
            Termos e<br />
            <span className="italic font-light text-secondaryContainer">Condições de Uso</span>
          </h1>
          <p className="text-xl font-body text-umber leading-relaxed max-w-2xl font-medium">
            Ao usar a loja online Essência Cósmica (operada por JULIANA DA SILVA SOUZA, CNPJ 69.137.874/0001-91, localizada na Travessa Maria Helena, 8 - Vila Monumento, São Paulo - SP, CEP 01553-020), você concorda com as regrinhas abaixo, estruturadas à luz do <strong className="text-umber font-semibold">Decreto Federal nº 7.962/2013</strong>:
          </p>
        </header>

        <div className="space-y-16">
          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              3.1. Produtos Artesanais
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Nós fazemos criações artesanais e ritualísticas.
              </p>
              <ul className="space-y-4 my-6 list-none pl-0">
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span>Nossas fragrâncias e cosméticos botânicos operam em formulações de baixo risco sanitário, por isso, a <strong className="text-umber font-semibold">Lei nº 15.154/2025</strong> nos isenta da obrigatoriedade do registro prévio na Anvisa.</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span>Como tudo é feito à mão com ingredientes naturais, é super normal que aconteçam pequenas variações de cor, textura ou aroma entre uma leva e outra. Isso não é um defeito, é o que garante que o produto é único e 100% artesanal!</span>
                </li>
              </ul>
            </div>
          </section>

          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              3.2. Cuidado e Segurança (Prevenção de Danos)
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Sua segurança vem primeiro. Por mandamento dos <strong className="text-umber font-semibold">Artigos 8º, 9º e 10º do CDC</strong>, destacamos avisos importantes sobre o uso de nossos produtos:
              </p>
              <ul className="space-y-4 my-6 list-none pl-0">
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Velas:</strong> Podem causar incêndios se usadas perto de tecidos, materiais inflamáveis, correntes de ar ou sem supervisão. Mantenha longe de crianças e animais e sempre queime em superfícies seguras e termorresistentes.</span>
                </li>
                <li className="flex gap-3">
                  <span className="text-secondaryContainer font-bold">→</span>
                  <span><strong className="text-umber font-semibold">Óleos e Botânicos:</strong> São potentes e podem dar alergia. Sempre faça um teste em uma pequena parte da pele antes de usar muito. Se a pele ficar irritada ou vermelha, pare de usar na mesma hora.</span>
                </li>
              </ul>
              <div className="mt-6 p-6 bg-secondary/30 rounded-2xl border border-outline/50">
                <p className="mb-0 text-umber/90 text-sm">
                  A loja não se responsabiliza por acidentes se o produto for usado de forma errada, perigosa ou negligente (em obediência à regra do &ldquo;Fato do Produto&rdquo; no <strong className="text-umber font-semibold">Art. 12 do CDC</strong>). Por fim, nossos produtos têm fins espirituais, mas não substituem tratamentos médicos ou psicológicos.
                </p>
              </div>
            </div>
          </section>

          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              3.3. Preços e Compra
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                O preço que vale é sempre aquele que aparece na hora que você vai finalizar o pagamento (o Sumário do Contrato no checkout). Lá você vai ver tudo de forma transparente: o valor do produto, o custo do frete e o prazo de entrega.
              </p>
              <p className="mb-4">
                Se por algum bug de sistema duas pessoas comprarem a última unidade de um produto exatamente no mesmo momento, faremos o cancelamento da cobrança e devolveremos o seu dinheiro imediatamente.
              </p>
            </div>
          </section>

          <section className="relative before:absolute before:inset-y-0 before:-left-6 before:w-1 before:bg-primary">
            <h2 className="font-headline text-2xl sm:text-3xl tracking-tight text-umber mb-6 font-bold">
              3.4. Atendimento
            </h2>
            <div className="prose prose-lg prose-neutral font-body text-umber leading-relaxed font-medium">
              <p className="mb-4">
                Ficou com dúvida, teve algum problema ou quer dar uma sugestão? Escreva para <a href={`mailto:${CONTACT_EMAIL}`} className="text-secondaryContainer underline decoration-primary/30 underline-offset-4 hover:decoration-primary transition-colors">{CONTACT_EMAIL}</a>. Prometemos responder o mais rápido possível!
              </p>
            </div>
          </section>
        </div>
      </article>
      </main>
    </>
  );
}
