"use client";

import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { Typography } from "@/reusable/ui/typography";
import { Reveal } from "./motion";

// The owner's FAQ copy from FaqSection, unchanged.
const faqData = [
  {
    question: "Preciso ter experiência com misticismo ou rituais para usar os produtos?",
    answer: "Não, você não precisa de nenhuma experiência prévia. Nossos produtos já chegam até você com a energia limpa e consagrada. Para usar, basta reservar um momento de presença no seu dia e seguir a orientação de intenção que acompanha cada criação. Se você quiser se aprofundar nesse universo e aprender mais sobre práticas simples para o seu dia a dia, convidamos você a acompanhar nossas redes sociais."
  },
  {
    question: "Como funciona o processo de energização e limpeza dos produtos?",
    answer: "O nosso processo começa antes do envase. Assim que preparamos os itens, fazemos a limpeza energética de todas as embalagens com sal grosso. Depois, colocamos as criações em contato direto com a natureza para tomarem um banho sob a luz da lua. Durante esse momento, recitamos palavras específicas que funcionam como uma canalização de pensamentos e intenções, ativando exatamente a energia que aquele produto se propõe a despertar na sua rotina."
  },
  {
    question: "Como funciona a pré-venda?",
    answer: "Como todas as nossas criações são produzidas de forma totalmente artesanal e precisam passar pelo tempo certo de fabricação e energização na lua, não trabalhamos com grandes estoques à pronta entrega. A pré-venda serve para você garantir o seu produto do próximo lote com antecedência. Assim que o lote é finalizado e consagrado, seu pedido é separado e despachado."
  },
  {
    question: "Como posso acompanhar o status do meu pedido e saber quando ele será enviado?",
    answer: "Você pode acompanhar todas as etapas diretamente no seu perfil aqui no site, acessando o menu Pedidos. Assim que a sua encomenda for enviada, você receberá um e-mail confirmando o despacho junto com o link de rastreamento. Se precisar de qualquer suporte durante o caminho, nossa equipe também está disponível para ajudar você pelo nosso e-mail ou pelo WhatsApp oficial."
  },
  {
    question: "Como funciona a devolução de embalagens com desconto?",
    answer: "Por enquanto, essa opção é válida exclusivamente para pedidos entregues na cidade de São Paulo. Ao preencher seu endereço de entrega em São Paulo no checkout, aparecerá uma caixa de seleção para você indicar que fará a devolução de um frasco antigo. O desconto é aplicado automaticamente no valor do produto antes de você pagar. Nosso entregador estará instruído a receber a embalagem antiga no momento da entrega. Caso você não entregue o frasco na hora, basta pagar a diferença do desconto para receber a encomenda. Se a devolução não for feita e a diferença não for paga, o produto não é entregue e nós fazemos o estorno do valor pago pela criação."
  },
  {
    question: "Quais são as formas de pagamento aceitas?",
    answer: "Atualmente aceitamos pagamentos exclusivamente via Pix. O QR Code e a chave copia e cola são gerados na hora de finalizar o pedido no checkout, garantindo a aprovação imediata para iniciarmos o preparo da sua encomenda."
  },
  {
    question: "Qual é a política da loja para trocas, devoluções ou itens danificados no transporte?",
    answer: "Como nossos produtos são feitos em pequenos lotes artesanais e passam por rituais de energização individuais, não aceitamos trocas ou devoluções. Contudo, se a sua encomenda sofrer qualquer avaria durante o transporte, basta entrar em contato com a gente pelas nossas redes ou e-mail, enviar uma foto comprovando o dano no momento da abertura do pacote, que faremos a devolução integral do seu dinheiro sem complicações."
  }
];

/**
 * Editorial FAQ: numbered hairline rows, a plus that turns into a minus (rotation, 200ms ease-out),
 * and a short height animation (320ms open / 220ms close; closing is faster, the user already decided).
 */
export function FaqEditorial() {
  return (
    <section className="relative bg-umber py-28 md:py-40">
      <div className="mx-auto grid max-w-[1600px] grid-cols-1 gap-14 px-page-margin md:grid-cols-12 md:gap-8">
        <div className="md:col-span-4">
          <Reveal className="md:sticky md:top-32">
            <Typography variant="eyebrow" color="accent" className="mb-6">
              Dúvidas
            </Typography>
            <Typography variant="displaySm" as="h2" color="dark-bg">
              Perguntas{" "}
              <Typography as="em" variant="editorial" color="accent" className="text-[1.1em]">
                frequentes
              </Typography>
            </Typography>
          </Reveal>
        </div>

        <Reveal className="md:col-span-7 md:col-start-6">
          <AccordionPrimitive.Root type="single" collapsible className="border-b border-on-surface/12">
            {faqData.map((item, i) => (
              <AccordionPrimitive.Item key={item.question} value={`q-${i}`} className="border-t border-on-surface/12">
                <AccordionPrimitive.Header>
                  <AccordionPrimitive.Trigger className="group grid w-full cursor-pointer grid-cols-[2.5rem_1fr_auto] items-baseline gap-x-3 py-7 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring md:grid-cols-[3.5rem_1fr_auto] md:py-8">
                    <Typography as="span" variant="numeral" color="accent">
                      {String(i + 1).padStart(2, "0")}
                    </Typography>
                    <Typography as="span" variant="question" color="dark-bg" className="transition-opacity duration-200 group-hover:opacity-80">
                      {item.question}
                    </Typography>
                    <span aria-hidden className="relative ml-4 size-4 self-center">
                      <span className="absolute left-0 top-1/2 h-px w-4 -translate-y-1/2 bg-on-surface" />
                      <span className="absolute left-0 top-1/2 h-px w-4 -translate-y-1/2 rotate-90 bg-on-surface transition-transform duration-200 ease-[var(--ease-out-strong)] group-data-[state=open]:rotate-0" />
                    </span>
                  </AccordionPrimitive.Trigger>
                </AccordionPrimitive.Header>
                <AccordionPrimitive.Content className="ec-accordion overflow-hidden">
                  <div className="grid grid-cols-[2.5rem_1fr] gap-x-3 pb-8 md:grid-cols-[3.5rem_1fr]">
                    <Typography variant="prose" color="muted" className="col-start-2 pr-8">
                      {item.answer}
                    </Typography>
                  </div>
                </AccordionPrimitive.Content>
              </AccordionPrimitive.Item>
            ))}
          </AccordionPrimitive.Root>
        </Reveal>
      </div>
    </section>
  );
}
