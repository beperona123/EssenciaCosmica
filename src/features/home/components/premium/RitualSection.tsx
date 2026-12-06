import Image from "next/image";
import { AfterLoad } from "./AfterLoadGrain";
import { Typography } from "@/reusable/ui/typography";
import { Grain, Reveal } from "./motion";

// The owner's copy from the old wheel (DifferentialsSection), unchanged; only the short labels are new.
const STEPS = [
  {
    label: "Feito à mão",
    title: "Intenção pura em cada criação",
    text: [
      "Por trás de cada produto nosso não existe uma fábrica ou linha de produção. Somos apenas um casal cuidando de cada detalhe com as próprias mãos, selecionando os ingredientes a dedo e colocando toda nossa atenção e emoções no processo.",
    ],
  },
  {
    label: "Consagrado na lua",
    title: "Energia purificada para ancorar seus momentos",
    text: [
      "O nosso processo vai muito além da produção artesanal. Assim que finalizamos a fórmula principal dos produtos, limpamos a energia de cada embalagem com sal grosso para neutralizar qualquer interferência externa.",
      "Em seguida, levamos o lote para banhar sob a luz da lua, realizando uma cerimônia com palavras de intenção. Tudo chega à sua casa limpo, energizado e pronto para você utilizar nos seus rituais, intensificando ainda mais suas intenções.",
    ],
  },
  {
    label: "Lotes limitados",
    title: "Exclusividade no seu tempo, sem correria",
    text: [
      "Produzir respeitando o tempo do universo significa trabalhar em lotes especiais com um número limitado de produtos. Para que você consiga planejar os seus rituais sem a ansiedade de ficar sem o seu produto favorito, mantemos sempre uma quantidade reservada em pré-venda.",
      "Assim, você garante a sua unidade do próximo lote consagrado antes mesmo de o estoque esgotar.",
    ],
  },
  {
    label: "De volta à terra",
    title: "Respeito ao ciclo da Terra",
    text: [
      "Acreditamos que o que vem da natureza precisa voltar para ela sempre. Nossas embalagens são inteiramente recicláveis e pensadas para respeitar o ciclo do cosmos. Se você mora na cidade de São Paulo e já comprou algo de nós, pode marcar a devolução da embalagem antiga na hora de realizar sua compra e garantir 5% de desconto.",
    ],
  },
];

/**
 * The process, as four numbered steps. Two scroll-linked details, both decoration:
 * the moon turns slowly as the section passes, and a hairline fills beside the steps.
 */
export function RitualSection() {
  return (
    <section className="ec-ritual relative overflow-hidden supports-[overflow:clip]:overflow-clip bg-surface-container py-28 md:py-40">
      <Grain />
      <div className="relative z-10 mx-auto max-w-[1600px] px-page-margin">
        <Reveal className="max-w-3xl">
          <Typography variant="eyebrow" color="accent" className="mb-6">
            O processo
          </Typography>
          <Typography variant="displaySm" as="h2" color="dark-bg">
            Do nosso altar{" "}
            <Typography as="em" variant="editorial" color="accent" className="text-[1.1em]">
              para o seu.
            </Typography>
          </Typography>
        </Reveal>

        <div className="mt-16 grid grid-cols-1 gap-16 md:mt-24 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-5">
            <div className="relative mx-auto aspect-square w-3/4 max-w-md md:sticky md:top-32 md:w-full">
              <div
                aria-hidden
                className="absolute inset-[-15%] rounded-full bg-[radial-gradient(closest-side,var(--color-secondary),transparent)] opacity-35 blur-2xl"
              />
              <div className="ec-moon relative h-full w-full">
                <AfterLoad>
                <Image src="/illustrations/moon_v1.webp" alt="" fill sizes="(max-width: 768px) 70vw, 35vw" className="object-contain" />
                </AfterLoad>
              </div>
            </div>
          </div>

          <ol className="ec-steps relative md:col-span-6 md:col-start-7">
            {/* Progress hairline: a track and a fill that grows with the reading position. */}
            <span aria-hidden className="absolute bottom-0 left-0 top-0 w-px bg-on-surface/10" />
            <span
              aria-hidden
              className="ec-steps-fill absolute bottom-0 left-0 top-0 w-px origin-top bg-tertiary-container"
            />
            {STEPS.map((step, i) => (
              <li key={step.title} className="pb-16 pl-8 last:pb-0 md:pb-24 md:pl-14">
                <Reveal>
                  <div className="mb-5 flex items-baseline gap-4">
                    <Typography as="span" variant="numeral" color="accent">
                      {String(i + 1).padStart(2, "0")}
                    </Typography>
                    <Typography as="span" variant="eyebrow" color="muted">
                      {step.label}
                    </Typography>
                  </div>
                  <Typography as="h3" variant="stepTitle" color="dark-bg" className="mb-5">
                    {step.title}
                  </Typography>
                  <div className="flex flex-col gap-4">
                    {step.text.map((paragraph) => (
                      <Typography key={paragraph.slice(0, 24)} variant="prose" color="muted">
                        {paragraph}
                      </Typography>
                    ))}
                  </div>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
