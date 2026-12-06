import Image from "next/image";
import { AfterLoad } from "./AfterLoadGrain";
import { Typography } from "@/reusable/ui/typography";
import { ImageReveal, Reveal } from "./motion";

// The owner's copy from FoundersSection, unchanged; the role labels are new.
const FOUNDERS = [
  {
    name: "Juliana Souza",
    role: "Intuição e ritual",
    image: "/images/juliana_home.jpeg",
    text: [
      "Eu sou a Ju. Sou umbandista, jogo tarô e tenho uma mediunidade muito aflorada desde nova.",
      "A espiritualidade faz parte de quem eu sou e da minha rotina, sempre guiada pelos meus protetores. Para mim, mexer com ervas, aromas e com os elementos da natureza é um ato sagrado.",
      "É esse meu lado intuitivo e o meu olhar espiritual que garantem que cada criação nasça com o carinho, a intenção e a energia certa para o seu ritual.",
    ],
  },
  {
    name: "Bernardo Perona",
    role: "Design e tecnologia",
    image: "/images/bernardo_home.jpeg",
    text: [
      "Eu sou o Bernardo. No meu dia a dia, eu trabalho como desenvolvedor de jogos, designer e programador, e sou completamente apaixonado por mitologia e rituais antigos.",
      "Mesmo sendo agnóstico, eu enxergo nos rituais uma ferramenta incrível de foco, intenção e presença para a nossa vida.",
      "Eu cuido de toda a experiência visual da marca, da tecnologia do site e de traduzir todo esse universo místico em produtos bonitos, práticos e fáceis de usar.",
    ],
  },
];

export function FoundersEditorial() {
  return (
    <section className="relative bg-surface py-28 md:py-40">
      <div className="mx-auto max-w-[1600px] px-page-margin">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <Reveal className="md:col-span-7">
            <Typography variant="eyebrow" color="accent-light-bg" className="mb-6">
              Quem faz
            </Typography>
            <Typography variant="displaySm" as="h2" color="light-bg">
              A energia que move a{" "}
              <Typography as="em" variant="editorial" color="accent-light-bg" className="text-[1.1em]">
                Essência Cósmica
              </Typography>
            </Typography>
          </Reveal>
          <Reveal delay={0.1} className="md:col-span-4 md:col-start-9 md:self-end">
            <Typography variant="prose" color="muted-light-bg">
              Um ritual nasce quando a sua intenção encontra a força da natureza. Em vez de você reunir ervas, aromas e
              ingredientes, nós fazemos esse trabalho por você. Por trás de cada fórmula, dois fundadores que se
              completam e dão alma à loja.
            </Typography>
          </Reveal>
        </div>

        <div className="mt-20 grid grid-cols-1 gap-20 md:mt-28 md:grid-cols-12 md:gap-8">
          {FOUNDERS.map((founder, i) => (
            <article
              key={founder.name}
              className={i === 0 ? "md:col-span-5" : "md:col-span-5 md:col-start-8 md:mt-48"}
            >
              <ImageReveal className="group aspect-[4/5] w-full rounded-[var(--radius)] bg-surface-container">
                <AfterLoad>
                <Image
                  src={founder.image}
                  alt={founder.name}
                  fill
                  sizes="(max-width: 768px) 90vw, 40vw"
                  className="object-cover object-[center_32%] transition-transform duration-700 ease-[var(--ease-out-strong)] group-hover:scale-[1.03]"
                />
                </AfterLoad>
              </ImageReveal>
              <Reveal className="mt-8">
                <div className="flex items-baseline justify-between gap-4 border-b border-umber/15 pb-5">
                  <Typography as="h3" variant="stepTitle" color="light-bg">
                    {founder.name}
                  </Typography>
                  <Typography as="span" variant="eyebrow" color="accent-light-bg" className="shrink-0">
                    {founder.role}
                  </Typography>
                </div>
                <div className="mt-6 flex flex-col gap-4">
                  {founder.text.map((paragraph) => (
                    <Typography key={paragraph.slice(0, 24)} variant="prose" color="muted-light-bg">
                      {paragraph}
                    </Typography>
                  ))}
                </div>
              </Reveal>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
