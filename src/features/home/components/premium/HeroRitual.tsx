import type { CSSProperties, ReactNode } from "react";
import { HeroPhoto } from "@/features/home/components/HeroPhoto";
import { Typography } from "@/reusable/ui/typography";
import { PublicHeader } from "@/reusable/layout/PublicHeader";
import { MaskLine, d } from "./motion";
import { HeroPaperIntro } from "@/features/home/components/HeroPaperIntro";

/**
 * Hero, choreographed once per visit (CSS, so it runs before hydration and never blocks a click):
 *   photo settles 0ms/1800ms (stage) -> eyebrow fades 200ms (decoration)
 *   -> headline lines rise 260/360/440ms (lead, shrinking gaps) -> lede 620ms -> CTA 700ms (support)
 *   -> scroll cue fades 1200ms (decoration).
 * On scroll the photo drifts slower than the copy (parallax), the copy fades out (CSS scroll timeline).
 */
export function HeroRitual({ cta }: { cta: ReactNode }) {
  return (
    <section className="group/hero relative h-svh min-h-[620px] w-full overflow-hidden bg-surface-container">
      <HeroPaperIntro />
      <PublicHeader navItems={[{ label: "Produtos", href: "/produtos" }]} animateIntro />

      {/* Stage: the product photograph. */}
      <div className="ec-parallax-media absolute inset-0">
        <div className="ec-settle absolute inset-0 [&_img]:absolute [&_img]:inset-0 [&_img]:size-full">
          <HeroPhoto />
        </div>
      </div>

      {/* Legibility scrims, built from theme tokens; the bottom one melts into the next section. */}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-surface-container/90 from-10% via-surface-container/45 via-45% to-transparent to-70% md:bg-gradient-to-r md:from-0% md:via-50% md:to-100% md:from-surface-container/80 md:via-surface-container/25" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-surface-container via-surface-container/40 to-transparent" />

      <div
        className="ec-parallax-copy relative z-10 mx-auto flex h-full w-full max-w-[1600px] flex-col justify-between px-page-margin pb-10 pt-[calc(var(--header-edge-bottom)+2.5rem)] md:justify-end-safe md:gap-[clamp(1.5rem,4.5svh,3rem)] md:pt-[calc(var(--header-edge-bottom)+clamp(1.5rem,4svh,2.5rem))] md:pb-[clamp(2rem,6svh,5rem)]"
      >
        <div className="max-w-[52rem] md:max-w-[58rem]">
          <Typography variant="eyebrow" color="dark-bg" className="ec-fade mb-5 opacity-80 md:mb-7" style={d(200)}>
            Desejo<span className="hidden md:inline"> · Blend de óleos essenciais</span>
          </Typography>
          <Typography variant="display" as="h1" color="dark-bg" className="md:text-[clamp(2.75rem,min(6.2vw,11svh),5.75rem)]">
            <MaskLine delay={260}>Ative o</MaskLine>
            <MaskLine delay={360}>magnetismo que</MaskLine>
            <MaskLine delay={440}>
              existe em você.
            </MaskLine>
          </Typography>
          <Typography variant="lede" color="dark-bg" className="ec-rise mt-6 max-w-[34ch] opacity-90 md:mt-[clamp(1rem,3svh,2rem)] md:max-w-[42ch]" style={d(620)}>
            Baunilha, Rosa, Lavanda e Sândalo: essências ardentes do universo para um ritual diário de ativação da
            energia de atração.
          </Typography>
        </div>

        <div className="ec-rise flex flex-col items-start gap-5 md:flex-row md:items-center md:gap-8" style={{ ...d(700), "--rise": "8px" } as CSSProperties}>
          {cta}
        </div>
      </div>

      {/* Scroll cue: decoration, fades in last; the line loops slowly (linear-ish, constant). */}
      <div aria-hidden className="ec-fade absolute bottom-8 right-[var(--page-margin)] z-10 hidden flex-col items-center gap-3 md:flex" style={d(1200)}>
        <Typography as="span" variant="eyebrow" color="dark-bg" className="[writing-mode:vertical-rl] opacity-70">
          Role
        </Typography>
        <span className="relative h-14 w-px overflow-hidden bg-on-surface/20">
          <span className="ec-scroll-cue absolute inset-0 bg-on-surface" />
        </span>
      </div>
    </section>
  );
}
