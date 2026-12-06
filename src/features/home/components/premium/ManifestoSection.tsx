import type { CSSProperties } from "react";
import { Typography } from "@/reusable/ui/typography";
import { Grain, Reveal } from "./motion";

// Words wrapped in *asterisks* are set in the italic accent face.
const MANIFESTO =
  "Um ritual nasce quando a sua *intenção* encontra a força da natureza. Nós reunimos as ervas, os aromas e a luz da lua. Você traz só o que *importa.*";

/**
 * The manifesto reads itself as you scroll: each word goes from dim to full as the paragraph
 * passes the middle of the screen. Opacity only (no movement), so it stays under reduced motion.
 */
export function ManifestoSection() {
  const words = MANIFESTO.split(" ");

  return (
    <section className="relative overflow-hidden supports-[overflow:clip]:overflow-clip bg-surface-container py-28 md:py-44">
      <Grain />
      <div className="relative z-10 mx-auto grid max-w-[1600px] grid-cols-1 gap-10 px-page-margin md:grid-cols-12">
        <Reveal className="md:col-span-3">
          <Typography variant="eyebrow" color="accent" className="md:pt-4">
            Manifesto
          </Typography>
        </Reveal>
        <Typography variant="statement" color="dark-bg" className="ec-manifesto md:col-span-9">
          {words.map((word, i) => (
            <Word key={i} index={i} count={words.length} word={word} />
          ))}
        </Typography>
      </div>
    </section>
  );
}

function Word({ word, index, count }: { word: string; index: number; count: number }) {
  const accent = word.startsWith("*");
  const text = word.replaceAll("*", "");
  return (
    <>
      <span style={{ "--i": index, "--n": count } as CSSProperties} className={accent ? "ec-word italic text-tertiary-container" : "ec-word"}>
        {text}
      </span>{" "}
    </>
  );
}
