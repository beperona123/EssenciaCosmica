"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import { motion, useMotionValue, useTransform, useDragControls, animate } from "framer-motion";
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

const FounderContent = ({ founder, reverse, reverseMobile, lightBG }: { founder: typeof founders.juliana, reverse?: boolean, reverseMobile?: boolean, lightBG?: boolean }) => (
  <div className={`grid grid-cols-1 auto-rows-fr md:flex w-full h-full ${reverse ? 'md:flex-row-reverse' : 'md:flex-row'}`}>
    {/* Image Side */}
    <div className={`w-full md:w-1/2 relative ${reverseMobile ? 'order-last md:order-none' : ''}`}>
      <Image
        src={founder.image}
        alt={founder.name}
        fill
        sizes="(max-width: 768px) 100vw, 50vw"
        className="object-cover object-[center_25%] md:object-top"
      />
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
  const sliderPos = useMotionValue(0);
  const dragControls = useDragControls();

  const [isDragging, setIsDragging] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const sizeRef = useRef({ width: 0, height: 0, isMobile: false });
  const hasDragged = useRef(false);
  const prevIsMobile = useRef<boolean | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const observer = new ResizeObserver(() => {
      if (!containerRef.current) return;
      const cWidth = containerRef.current.offsetWidth;
      const cHeight = containerRef.current.offsetHeight;
      const mobile = window.innerWidth < 768;

      sizeRef.current = { width: cWidth, height: cHeight, isMobile: mobile };
      setIsMobile(mobile);

      if (!hasDragged.current || prevIsMobile.current !== mobile) {
        if (cWidth > 0 && cHeight > 0) {
          sliderPos.set(mobile ? cHeight / 2 : cWidth / 2);
        }
        if (prevIsMobile.current !== mobile) {
          hasDragged.current = false;
        }
      }
      prevIsMobile.current = mobile;
    });

    observer.observe(containerRef.current);

    // Initial check
    const cWidth = containerRef.current.offsetWidth;
    const cHeight = containerRef.current.offsetHeight;
    if (cWidth > 0 && cHeight > 0) {
      const mobile = window.innerWidth < 768;
      sliderPos.set(mobile ? cHeight / 2 : cWidth / 2);
      prevIsMobile.current = mobile;
    }

    return () => observer.disconnect();
  }, [sliderPos]);

  // clip-path for Juliana (top layer)
  // Desktop: Left side. Mobile: Top side.
  const clipPathJulianaX = useTransform(sliderPos, (x) => `inset(0px calc(100% - ${x}px) 0px 0px)`);
  const clipPathJulianaY = useTransform(sliderPos, (y) => `inset(0px 0px calc(100% - ${y}px) 0px)`);

  // clip-path for Bernardo (bottom layer)
  // Desktop: Right side. Mobile: Bottom side.
  const clipPathBernardoX = useTransform(sliderPos, (x) => `inset(0px 0px 0px ${x}px)`);
  const clipPathBernardoY = useTransform(sliderPos, (y) => `inset(${y}px 0px 0px 0px)`);

  const halfBernardoOpacity = 0.2;

  // Gradients logic
  const julianaOpacity = useTransform(sliderPos, (pos) => {
    const { width, height, isMobile } = sizeRef.current;
    if (isMobile) {
      const size = height;
      if (!size) return 1;
      const half = size / 2;
      if (pos >= half) {
        return (size - pos) / half;
      }
      return 1;
    } else {
      const size = width;
      if (!size) return 1;
      const half = size / 2;
      if (pos <= half) {
        return pos / half;
      }
      return 1;
    }
  });

  const bernardoOpacity = useTransform(sliderPos, (pos) => {
    const { width, height, isMobile } = sizeRef.current;
    if (isMobile) {
      const size = height;
      if (!size) return 0.5;
      const half = size / 2;
      if (pos >= half) {
        const progress = (size - pos) / half;
        return 1 - progress * (1 - halfBernardoOpacity);
      }
      const progress = pos / half;
      return progress * halfBernardoOpacity;
    } else {
      const size = width;
      if (!size) return 0.5;
      const half = size / 2;
      if (pos <= half) {
        const progress = pos / half;
        return 1 - progress * (1 - halfBernardoOpacity);
      }
      const progress = (pos - half) / (size - half);
      return halfBernardoOpacity - progress * halfBernardoOpacity;
    }
  });

  const julianaGradient = isMobile
    ? "linear-gradient(to top, #632374 0%, #ffffff 100%)"
    : "linear-gradient(to right, #632374 0%, #ffffff 100%)";

  const bernardoGradient = isMobile
    ? "linear-gradient(to bottom, #f3bd2aff 0%, #ffffff 100%)"
    : "linear-gradient(to left, #f3bd2aff 0%, #ffffff 100%)";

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
        <Image
          src={"/illustrations/snakes_v1.png"}
          alt="Snakes"
          width={1645}
          height={1667}
          className="hidden min-[640px]:block max-w-none absolute w-[150vw] lg:w-[100vw] h-auto left-1/2 translate-x-[-50%] top-[55vw] min-[768px]:top-[25vw] min-[1024px]:top-[35vw] min-[1500px]:top-[15vw]"
          style={{ transformOrigin: "center" }}
        />
      </div>
      <div className="bg-cover bg-center w-full h-full opacity-20  absolute inset-0 z-2" style={{ backgroundImage: "url('/images/grungy_texture.jpg')" }}></div>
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
            <FounderContent founder={founders.juliana} reverseMobile={false} lightBG={false} />
          </motion.div>

          {/* Bernardo (Bottom Layer) */}
          <motion.div
            className="relative w-full h-full z-10"
            style={{ clipPath: isMobile ? clipPathBernardoY : clipPathBernardoX }}
          >
            <FounderContent founder={founders.bernardo} reverse={true} reverseMobile={true} lightBG={true} />
          </motion.div>

          {/* Divider & Handle */}
          <motion.div
            key={isMobile ? 'mobile' : 'desktop'}
            className={`absolute top-0 left-0 bg-pure-white/20 z-20 pointer-events-none ${isMobile ? 'right-0 h-[2px] w-full' : 'bottom-0 w-[2px] h-full'}`}
            style={{
              x: isMobile ? 0 : sliderPos,
              y: isMobile ? sliderPos : 0
            }}
            drag={isMobile ? "y" : "x"}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={containerRef}
            dragElastic={0}
            dragMomentum={false}
            onDragStart={() => {
              setIsDragging(true);
              hasDragged.current = true;
            }}
            onDragEnd={() => {
              setIsDragging(false);
              const { width, height, isMobile } = sizeRef.current;
              const size = isMobile ? height : width;
              if (!size) return;

              const currentPos = sliderPos.get();
              const ratio = currentPos / size;

              let target = size / 2;
              if (ratio < 0.25) target = 0;
              else if (ratio > 0.75) target = size;

              animate(sliderPos, target, {
                type: "spring",
                stiffness: 400,
                damping: 30
              });
            }}
          >
            <div
              onPointerDown={(e) => dragControls.start(e, { snapToCursor: false })}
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
