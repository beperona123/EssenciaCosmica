import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { Typography } from "@/components/ui/typography";
import Link from "next/link";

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
    answer: "Como todas as nossas criações são produzidas de forma totalmente artesanal e precisam passar pelo tempo certo de fabricação e energização na lua, não trabalhamos com grandes estoques a pronta entrega. A pré-venda serve para você garantir o seu produto do próximo lote com antecedência. Assim que o lote é finalizado e consagrado, seu pedido é separado e despachado."
  },
  {
    question: "Como posso acompanhar o status do meu pedido e saber quando ele será enviado?",
    answer: "Você pode acompanhar todas as etapas diretamente no seu perfil aqui no site, acessando o menu Pedidos. Assim que a sua encomenda for enviada, você receberá um e-mail confirmando o despacho junto com o link de rastreamento. Se precisar de qualquer suporte durante o caminho, nossa equipe também está disponível para te ajudar pelo nosso e-mail ou pelo WhatsApp oficial."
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

export function FaqSection() {
  // To create a grid we split the data into two columns for desktop
  const leftColumnFaq = faqData.slice(0, Math.ceil(faqData.length / 2));
  const rightColumnFaq = faqData.slice(Math.ceil(faqData.length / 2));

  return (
    <section className="py-10 md:py-12 lg:py-24 px-page-margin relative z-10  bg-surface-container">
      <div className="flex flex-col lg:flex-row lg:gap-24">
        {/* Left Side: Title */}
        <div className="w-full lg:w-1/3">
          <Typography variant="h1" as="h1" color="dark-bg" className="mb-6 lg:mb-0 lg:sticky lg:top-24 text-center lg:text-left">
            Perguntas Frequentes
          </Typography>
        </div>

        {/* Right Side: FAQ Grid */}
        <div className="w-full lg:w-2/3">
          {/* Mobile view (single column) */}
          <div className="lg:hidden space-y-4">
            <Accordion type="single" collapsible className="w-full space-y-4">
              {faqData.map((faq, index) => (
                <AccordionItem key={`left-${index}`} value={`item-l-${index}`} className="hover:bg-white/90 transition-colors duration-500 bg-surface border-2 border-white/90 rounded-lg backdrop-blur-sm overflow-hidden">
                  <AccordionTrigger className=" w-full py-4 px-6 cursor-pointer">
                    <Typography as="span" variant="body" color="light-bg" className="font-bold text-left">
                      {faq.question}
                    </Typography>
                  </AccordionTrigger>
                  <AccordionContent className="pb-6 px-6">
                    <Typography as="p" variant="body" color="light-bg" className="text-left">
                      {faq.answer}
                    </Typography>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>

          {/* Desktop view (two columns) */}
          <div className="hidden lg:grid grid-cols-2 gap-6 items-start">
            <Accordion type="single" collapsible className="w-full space-y-6">
              {leftColumnFaq.map((faq, index) => (
                <AccordionItem key={`left-${index}`} value={`item-l-${index}`} className="hover:bg-white/90 transition-colors duration-500 bg-surface border-2 border-white/90 rounded-lg backdrop-blur-sm overflow-hidden">
                  <AccordionTrigger className=" w-full py-4 px-6 cursor-pointer">
                    <Typography as="span" variant="body" color="light-bg" className="font-bold text-left">
                      {faq.question}
                    </Typography>
                  </AccordionTrigger>
                  <AccordionContent className="pb-6 px-6">
                    <Typography as="p" variant="body" color="light-bg" className="text-left">
                      {faq.answer}
                    </Typography>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>

            <Accordion type="single" collapsible className="w-full space-y-6">
              {rightColumnFaq.map((faq, index) => (
                <AccordionItem key={`left-${index}`} value={`item-l-${index}`} className="hover:bg-white/90 transition-colors duration-500 bg-surface border-2 border-white/90 rounded-lg backdrop-blur-sm overflow-hidden">
                  <AccordionTrigger className=" w-full py-4 px-6 cursor-pointer">
                    <Typography as="span" variant="body" color="light-bg" className="font-bold text-left">
                      {faq.question}
                    </Typography>
                  </AccordionTrigger>
                  <AccordionContent className="pb-6 px-6">
                    <Typography as="p" variant="body" color="light-bg" className="text-left">
                      {faq.answer}
                    </Typography>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </div>
      </div>
    </section>
  );
}
