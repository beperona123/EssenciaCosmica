"use client";

import { useState, useRef, useEffect } from "react";
import { useAfterLoad } from "@/hooks/useAfterLoad";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import Image from "next/image";
import { motion, useMotionValue, useTransform, animate } from "framer-motion";
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown } from "lucide-react";
import { Typography } from "@/reusable/ui/typography";

const founders = {
  juliana: {
    name: "Juliana Souza",
    text: [
      "Eu sou a Ju. Sou umbandista, jogo tarô e tenho uma mediunidade muito aflorada desde nova.",
      "A espiritualidade faz parte de quem eu sou e da minha rotina, sempre guiada pelos meus protetores. Para mim, mexer com ervas, aromas e com os elementos da natureza é um ato sagrado.",
      "É esse meu lado intuitivo e o meu olhar espiritual que garantem que cada criação nasça com o carinho, a intenção e a energia certa para o seu ritual."
    ],
    image: "/images/juliana_home.jpeg"
  },
  bernardo: {
    name: "Bernardo Perona",
    text: [
      "Eu sou o Bernardo. No meu dia a dia, eu trabalho como desenvolvedor de jogos, designer e programador, e sou completamente apaixonado por mitologia e rituais antigos.",
      "Mesmo sendo agnóstico, eu enxergo nos rituais uma ferramenta incrível de foco, intenção e presença para a nossa vida.",
      "Eu cuido de toda a experiência visual da marca, da tecnologia do site e de traduzir todo esse universo místico em produtos bonitos, práticos e fáceis de usar."
    ],
    image: "/images/bernardo_home.jpeg"
  }
};

// `showPhoto` waits for the page load: the photos sit below the hero and must not compete with it.
const FounderContent = ({ founder, reverse, reverseMobile, lightBG, showPhoto }: { founder: typeof founders.juliana, reverse?: boolean, reverseMobile?: boolean, lightBG?: boolean, showPhoto: boolean }) => (
  <div className={`grid grid-cols-1 auto-rows-fr md:flex w-full h-full ${reverse ? 'md:flex-row-reverse' : 'md:flex-row'}`}>
    {/* Image Side */}
    <div className={`w-full md:w-1/2 relative ${reverseMobile ? 'order-last md:order-none' : ''}`}>
      {showPhoto && <Image
        src={founder.image}
        alt={founder.name}
        fill
        sizes="(max-width: 768px) 100vw, 50vw"
        className="object-cover object-[center_25%] md:object-top"
      />}
    </div>

    {/* Text Side */}
    <div className="w-full md:w-1/2 p-8 md:p-12 lg:p-16 flex flex-col justify-center">
      <Typography variant="h3" as="h3" color={lightBG ? "light-bg" : "dark-bg"} className="mb-6">
        {founder.name}
      </Typography>
      <div className="flex flex-col gap-4">
        {founder.text.map((paragraph, index) => (
          <Typography key={index} variant="body" color={lightBG ? "light-bg" : "dark-bg"} className="d">
            {paragraph}
          </Typography>
        ))}
      </div>
    </div>
  </div>
);

export function FoundersSection() {
  const containerRef = useRef<HTMLDivElement>(null);
  const afterLoad = useAfterLoad();
  const breakpoint = useBreakpoint();
  // Where the divider sits, as a share (0..1) of the container along its axis. A ratio, not
  // pixels: nothing to measure at mount, so late-loading photos, rotation and scrolling cannot
  // leave the handle off-centre.
  const ratio = useMotionValue(0.5);

  const [isDragging, setIsDragging] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const isMobileRef = useRef(false);
  const prevIsMobile = useRef<boolean | null>(null);
  const grabOffset = useRef<number | null>(null);
  const snapAnimation = useRef<ReturnType<typeof animate> | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const sync = () => {
      const mobile = window.innerWidth < 768;
      isMobileRef.current = mobile;
      setIsMobile(mobile);
      // The axis changes at the breakpoint: start centred again.
      if (prevIsMobile.current !== null && prevIsMobile.current !== mobile) ratio.set(0.5);
      prevIsMobile.current = mobile;
    };

    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(container);
    return () => observer.disconnect();
  }, [ratio]);

  const position = useTransform(ratio, (r) => `${r * 100}%`);

  // clip-path for Juliana (top layer)
  // Desktop: Left side. Mobile: Top side.
  const clipPathJulianaX = useTransform(ratio, (r) => `inset(0px ${(1 - r) * 100}% 0px 0px)`);
  const clipPathJulianaY = useTransform(ratio, (r) => `inset(0px 0px ${(1 - r) * 100}% 0px)`);

  // clip-path for Bernardo (bottom layer)
  // Desktop: Right side. Mobile: Bottom side.
  const clipPathBernardoX = useTransform(ratio, (r) => `inset(0px 0px 0px ${r * 100}%)`);
  const clipPathBernardoY = useTransform(ratio, (r) => `inset(${r * 100}% 0px 0px 0px)`);

  const halfBernardoOpacity = 0.2;

  // Gradients logic
  const julianaOpacity = useTransform(ratio, (r) => {
    if (isMobileRef.current) return r >= 0.5 ? (1 - r) / 0.5 : 1;
    return r <= 0.5 ? r / 0.5 : 1;
  });

  const bernardoOpacity = useTransform(ratio, (r) => {
    if (isMobileRef.current) {
      if (r >= 0.5) return 1 - ((1 - r) / 0.5) * (1 - halfBernardoOpacity);
      return (r / 0.5) * halfBernardoOpacity;
    }
    if (r <= 0.5) return 1 - (r / 0.5) * (1 - halfBernardoOpacity);
    return halfBernardoOpacity - ((r - 0.5) / 0.5) * halfBernardoOpacity;
  });

  const julianaGradient = isMobile
    ? "linear-gradient(to top, #632374 0%, #ffffff 100%)"
    : "linear-gradient(to right, #632374 0%, #ffffff 100%)";

  const bernardoGradient = isMobile
    ? "linear-gradient(to bottom, #f3bd2aff 0%, #ffffff 100%)"
    : "linear-gradient(to left, #f3bd2aff 0%, #ffffff 100%)";

  // The pointer's distance along the container's axis, in pixels, read when it moves.
  const pointerOffset = (e: React.PointerEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const size = isMobileRef.current ? rect.height : rect.width;
    if (!size) return null;
    const start = isMobileRef.current ? rect.top : rect.left;
    return { size, offset: (isMobileRef.current ? e.clientY : e.clientX) - start };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    const at = pointerOffset(e);
    if (!at) return;
    snapAnimation.current?.stop();
    // Keep the point of the handle the finger grabbed under it: no jump on touch-down.
    grabOffset.current = at.offset - ratio.get() * at.size;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a nicety: without it the handle still follows while the pointer stays over it.
    }
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (grabOffset.current === null) return;
    const at = pointerOffset(e);
    if (!at) return;
    ratio.set(Math.min(1, Math.max(0, (at.offset - grabOffset.current) / at.size)));
  };

  const handlePointerEnd = () => {
    if (grabOffset.current === null) return;
    grabOffset.current = null;
    setIsDragging(false);

    const current = ratio.get();
    let target = 0.5;
    if (current < 0.25) target = 0;
    else if (current > 0.75) target = 1;

    snapAnimation.current = animate(ratio, target, {
      type: "spring",
      stiffness: 400,
      damping: 30,
    });
  };

  return (
    <section
      className={` py-10 md:py-12 lg:py-24 px-page-margin relative z-10 bg-cover bg-center w-full ${isDragging ? "select-none" : ""}`}
    >
      {/* Background Gradients for the whole section */}
      <motion.div className="absolute inset-0 z-1 pointer-events-none" style={{ background: bernardoGradient, opacity: bernardoOpacity }} />
      <motion.div className="absolute inset-0 z-0 pointer-events-none" style={{ background: julianaGradient, opacity: julianaOpacity }} />
      <div
        className="absolute top-0 bottom-0 left-0 right-0 z-3"
        style={{ overflow: "hidden" }}
      >
        {/* fix-home-snakes-early-fetch: `loading="lazy"` did not stop Chrome from fetching this
            hidden image with the hero on phones, so it renders only after load and only where shown. */}
        {afterLoad && breakpoint !== "mobile" && (
          <Image
            src={"/illustrations/snakes_v1.png"}
            alt="Snakes"
            width={1645}
            height={1667}
            sizes="(min-width: 1024px) 100vw, 150vw"
            className="hidden min-[640px]:block max-w-none absolute w-[150vw] lg:w-[100vw] h-auto left-1/2 translate-x-[-50%] top-[55vw] min-[768px]:top-[25vw] min-[1024px]:top-[35vw] min-[1500px]:top-[15vw]"
            style={{ transformOrigin: "center" }}
          />
        )}
      </div>
      {/* Decorative grain below the fold: fetched after load so it never competes with the hero. */}
      <div className="bg-cover bg-center w-full h-full opacity-20  absolute inset-0 z-2" style={afterLoad ? { backgroundImage: "url('/images/grungy_texture.webp')" } : undefined}></div>
      <div className="mx-auto flex flex-col items-center relative z-10 lg:max-w-6xl  w-full">
        <div className="flex flex-col justify-center items-center text-center mb-12">
          <Typography variant="h1" as="h1" color="light-bg" className="lg:mb-12 mb-6">
            A energia que move a Essência Cósmica
          </Typography>
          <Typography variant="body" color="light-bg" className="mb-6 ">
            Na Essência Cósmica, acreditamos que um ritual nasce quando a sua intenção encontra a força da natureza. Em vez de dedicar tempo reunindo ervas, aromas e ingredientes, nós fazemos esse trabalho por você, criando produtos artesanais prontos para o seu momento de autocuidado. Assim, você pode se concentrar apenas no que realmente importa: a intenção que deseja cultivar.
          </Typography>
          <Typography variant="body" color="light-bg" className="font-bold">
            Por trás de cada fórmula, existem dois fundadores que se completam e dão alma a loja:
          </Typography>
        </div>

        <div
          ref={containerRef}
          className={`w-full bg-transparent ${isMobile ? 'bg-linear-to-b' : 'bg-linear-to-r'} from-[var(--color-surface)] from-50% to-[#2a2a33] to-50% rounded-[2rem] shadow-xl max-w-md md:max-w-2xl lg:max-w-4xl overflow-hidden relative`}
        >
          {/* Juliana (Top Layer) */}
          <motion.div
            className="absolute inset-0 w-full h-full z-10"
            style={{ clipPath: isMobile ? clipPathJulianaY : clipPathJulianaX }}
          >
            <FounderContent founder={founders.juliana} reverseMobile={false} lightBG={false} showPhoto={afterLoad} />
          </motion.div>

          {/* Bernardo (Bottom Layer) */}
          <motion.div
            className="relative w-full h-full z-10"
            style={{ clipPath: isMobile ? clipPathBernardoY : clipPathBernardoX }}
          >
            <FounderContent founder={founders.bernardo} reverse={true} reverseMobile={true} lightBG={true} showPhoto={afterLoad} />
          </motion.div>

          {/* Divider & Handle: only the handle takes the pointer, the rest never reacts to it. */}
          <motion.div
            key={isMobile ? 'mobile' : 'desktop'}
            data-testid="founders-divider"
            className={`absolute bg-pure-white/20 z-20 pointer-events-none ${isMobile ? 'left-0 right-0 h-[2px] -translate-y-1/2' : 'top-0 bottom-0 w-[2px] -translate-x-1/2'}`}
            style={isMobile ? { top: position } : { left: position }}
          >
            <div
              data-testid="founders-handle"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 bg-surface-container rounded-full flex items-center justify-center shadow-lg cursor-grab active:cursor-grabbing pointer-events-auto backdrop-blur-md hover:scale-105 transition-transform"
              style={{ touchAction: "none" }}
            >
              {isMobile ? (
                <div className="flex flex-col items-center justify-center">
                  <ArrowUp className="w-4 h-4 text-pure-white pointer-events-none" />
                  <div className="h-[1px] w-4 bg-outline/30 my-1 pointer-events-none" />
                  <ArrowDown className="w-4 h-4 text-pure-white pointer-events-none" />
                </div>
              ) : (
                <>
                  <ArrowLeft className="w-4 h-4 text-pure-white pointer-events-none" />
                  <div className="w-[1px] h-4 bg-outline/30 mx-1 pointer-events-none" />
                  <ArrowRight className="w-4 h-4 text-pure-white pointer-events-none" />
                </>
              )}
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
