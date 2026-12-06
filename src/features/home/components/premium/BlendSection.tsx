import Image from "next/image";
import { AfterLoad } from "./AfterLoadGrain";
import { ArrowRight } from "lucide-react";
import { Typography } from "@/reusable/ui/typography";
import { buttonVariants } from "@/reusable/ui/button";
import { TransitionLink as Link } from "@/reusable/ui/TransitionLink";
import { ImageReveal, Reveal } from "./motion";

// DRAFT COPY (experiment): one sensory line per note, for the owner to rewrite.
const NOTES = [
  { numeral: "I", name: "Baunilha", line: "Doce e envolvente: aquece e aproxima." },
  { numeral: "II", name: "Rosa", line: "A flor do amor-próprio, clássica e magnética." },
  { numeral: "III", name: "Lavanda", line: "Traz leveza, para a intenção chegar inteira." },
  { numeral: "IV", name: "Sândalo", line: "Amadeirado e profundo: ancora o ritual no corpo." },
];

// Shrinking gaps between rows: a wave, not a metronome.
const ROW_DELAYS = [0, 0.08, 0.14, 0.18];

export function BlendSection({ href }: { href: string }) {
  return (
    <section className="relative bg-surface py-28 md:py-40">
      <div className="mx-auto grid max-w-[1600px] grid-cols-1 gap-14 px-page-margin md:grid-cols-12 md:gap-8">
        {/* The bottle, framed like a plate in a catalogue. Sticky on desktop while the notes scroll. */}
        <div className="md:col-span-5">
          <div className="md:sticky md:top-28">
            <ImageReveal className="aspect-[4/5] w-full rounded-[var(--radius)] bg-surface-container">
              <AfterLoad>
              <Image
                src="/images/hero_desejo_desktop.webp"
                alt="Frasco do Desejo, 10 ml, com lacre de cera roxa"
                fill
                // Cover-by-height crops a 16:9 frame into 4:5, so the rendered image is ~2.2x the box width.
                sizes="(max-width: 768px) 200vw, 95vw"
                className="object-cover object-[100%_50%]"
              />
              </AfterLoad>
            </ImageReveal>
            <Reveal delay={0.2} className="mt-4 flex justify-between">
              <Typography variant="eyebrow" color="muted-light-bg">Desejo</Typography>
              <Typography variant="eyebrow" color="muted-light-bg">10 ml</Typography>
            </Reveal>
          </div>
        </div>

        <div className="md:col-span-6 md:col-start-7 md:pt-10">
          <Reveal>
            <Typography variant="eyebrow" color="accent-light-bg" className="mb-6">
              O blend
            </Typography>
            <Typography variant="displaySm" as="h2" color="light-bg">
              Quatro essências,{" "}
              <Typography as="em" variant="editorial" color="accent-light-bg" className="text-[1.1em]">
                um só magnetismo.
              </Typography>
            </Typography>
            <Typography variant="prose" color="muted-light-bg" className="mt-6">
              Óleos essenciais 100% puros e naturais, combinados à mão em pequenos lotes e consagrados sob a lua
              antes de chegar até você.
            </Typography>
          </Reveal>

          <ol className="mt-14 border-b border-umber/15 md:mt-20">
            {NOTES.map((note, i) => (
              <li key={note.name}>
                <Reveal delay={ROW_DELAYS[i]} y={12}>
                  <div className="grid grid-cols-[3.25rem_1fr] items-baseline gap-x-4 border-t border-umber/15 py-7 md:grid-cols-[4rem_1fr_1.2fr] md:py-9">
                    <Typography as="span" variant="numeral" color="accent-light-bg">
                      {note.numeral}
                    </Typography>
                    <Typography as="h3" variant="noteName" color="light-bg">
                      {note.name}
                    </Typography>
                    <Typography variant="prose" color="muted-light-bg" className="col-start-2 mt-2 md:col-start-3 md:mt-0">
                      {note.line}
                    </Typography>
                  </div>
                </Reveal>
              </li>
            ))}
          </ol>

          <Reveal className="mt-12 flex flex-col gap-6 md:mt-16 md:flex-row md:items-center md:justify-between">
            <Typography variant="eyebrow" color="muted-light-bg">
              Blend de óleos essenciais · 100% puros e naturais
            </Typography>
            <Link href={href} className={buttonVariants({ variant: "ritualDark", size: "ritual" })}>
              Conhecer o Desejo
              <span className="flex size-8 items-center justify-center rounded-full bg-on-surface/10 transition-transform duration-200 ease-[var(--ease-out-strong)] group-hover:translate-x-1">
                <ArrowRight aria-hidden />
              </span>
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
