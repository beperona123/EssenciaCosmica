"use client";

import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";

export interface WheelSectionData {
  externalTitle: string;
  internalText: string | string[];
  icon: React.ElementType;
}

interface InteractiveWheelProps {
  sections: WheelSectionData[];
  showOuterCircle?: boolean;
  showInnerCircle?: boolean;
  showDividers?: boolean;
}

export function InteractiveWheel({
  sections,
  showOuterCircle = true,
  showInnerCircle = true,
  showDividers = true,
}: InteractiveWheelProps) {
  // Alterado: em vez de controlar apenas o índice, controlamos a rotação contínua para evitar giros reversos bruscos
  const [currentRotation, setCurrentRotation] = useState(0);
  // Controla o tipo de dispositivo para carregar a configuração correta
  const [deviceType, setDeviceType] = useState<"mobile" | "tablet" | "desktop">("desktop");

  useEffect(() => {
    const checkDevice = () => {
      const width = window.innerWidth;
      if (width < 768) {
        setDeviceType("mobile");
      } else if (width < 1024) {
        setDeviceType("tablet");
      } else {
        setDeviceType("desktop");
      }
    };
    checkDevice();
    window.addEventListener("resize", checkDevice);
    return () => window.removeEventListener("resize", checkDevice);
  }, []);

  const numSections = sections.length;
  if (numSections === 0) return null;

  const angleStep = 360 / numSections;

  const handleNext = () => {
    setCurrentRotation((prev) => prev - angleStep);
  };

  const handlePrev = () => {
    setCurrentRotation((prev) => prev + angleStep);
  };

  // Calcula o índice ativo baseado na rotação atual
  let activeIndex = Math.round(-currentRotation / angleStep) % numSections;
  if (activeIndex < 0) activeIndex += numSections;

  const viewBoxSize = 1600;
  const centerX = viewBoxSize / 2;
  const centerY = viewBoxSize / 2;

  // 1. Proporções Responsivas (Desktop, Tablet e Mobile)
  const sizes = {
    desktop: {
      outerRadius: 640,
      innerRadius: 600,
      moonRadius: 550,
      enableMoonMask: false, // Ativa a máscara de opacidade da lua
      rTextOffset: 100,
      arrowSpacing: 500,
      arrowYOffset: -260,
      visiblePercentage: 0.45,
      topMargin: 0,
      internalTextSize: 18,
      internalTextWidth: 1100, // Largura máxima (virtual) para o texto
      internalTextOffset: 540, // Agora é a distância ABSOLUTA a partir do centro
      externalTitleSize: 36,
      arrowIconSize: 48,
      maxTitleChars: 25, // Limite de caracteres antes de quebrar para a próxima linha
      noiseFrequency: 0.04,
      noiseScale: 8,
    },
    tablet: {
      // Valores intermediários para telas de 768px a 1024px
      outerRadius: 950,
      innerRadius: 500,
      moonRadius: 600,
      enableMoonMask: false,
      rTextOffset: 100,
      arrowSpacing: 700,
      arrowYOffset: -550,
      visiblePercentage: 0.50,
      topMargin: 0,
      internalTextSize: 24,
      internalTextWidth: 1000,
      internalTextOffset: 670, // Distância ABSOLUTA a partir do centro
      externalTitleSize: 48,
      arrowIconSize: 80,
      maxTitleChars: 20,
      noiseFrequency: 0.01, // Frequência ajustada para a tela
      noiseScale: 16, // Escala ajustada
    },
    mobile: {
      outerRadius: 2200,
      innerRadius: 850,
      moonRadius: 900,
      enableMoonMask: false,
      rTextOffset: 250,
      arrowSpacing: 550,
      arrowYOffset: -1450,
      visiblePercentage: 0.50,
      topMargin: 0,
      internalTextSize: 60,
      internalTextWidth: 1450,
      internalTextOffset: 1450, // Distância ABSOLUTA a partir do centro
      externalTitleSize: 120,
      arrowIconSize: 200,
      maxTitleChars: 15, // No mobile, quebra mais cedo pois a fonte é gigante
      noiseFrequency: 0.01,
      noiseScale: 32,
    },
  };

  const activeSizes = sizes[deviceType];
  const { outerRadius, innerRadius, moonRadius, rTextOffset, arrowYOffset, visiblePercentage, topMargin, internalTextSize, internalTextWidth, internalTextOffset, externalTitleSize, arrowIconSize, maxTitleChars, noiseFrequency, noiseScale, enableMoonMask } = activeSizes;

  // Função auxiliar para quebrar o título de forma inteligente no meio
  const splitTitle = (text: string, maxChars: number) => {
    if (text.length <= maxChars) return [text];
    const words = text.split(' ');
    if (words.length <= 1) return [text];

    const maxLines = deviceType === 'desktop' ? 2 : 3;
    let targetLines = Math.ceil(text.length / maxChars);
    if (targetLines > maxLines) targetLines = maxLines;
    if (targetLines > words.length) targetLines = words.length;

    // Lógica para balancear em 2 linhas
    if (targetLines === 2) {
      let splitPoint = Math.ceil(words.length / 2);
      let bestDiff = Infinity;
      for (let i = 1; i < words.length; i++) {
        const l1 = words.slice(0, i).join(' ');
        const l2 = words.slice(i).join(' ');
        const diff = Math.abs(l1.length - l2.length);
        if (diff < bestDiff) {
          bestDiff = diff;
          splitPoint = i;
        }
      }
      return [words.slice(0, splitPoint).join(' '), words.slice(splitPoint).join(' ')];
    }

    // Lógica para balancear em 3 linhas
    if (targetLines === 3) {
      let bestSplit = [words.join(' ')];
      let bestDiff = Infinity;
      for (let i = 1; i < words.length - 1; i++) {
        for (let j = i + 1; j < words.length; j++) {
          const l1 = words.slice(0, i).join(' ');
          const l2 = words.slice(i, j).join(' ');
          const l3 = words.slice(j).join(' ');
          const maxL = Math.max(l1.length, l2.length, l3.length);
          const minL = Math.min(l1.length, l2.length, l3.length);
          if (maxL - minL < bestDiff) {
            bestDiff = maxL - minL;
            bestSplit = [l1, l2, l3];
          }
        }
      }
      return bestSplit;
    }

    return [text];
  };

  // Lógica inteligente de visualização:
  // Descobre qual é o ponto mais alto (menor Y) entre o texto externo e as setas

  // Para o texto, se ele quebrar em até 3 linhas, a linha superior sobe mais (maxTitleLineHeight).
  // Além disso, precisamos considerar a altura física da própria fonte (fontAscender) acima da linha base do SVG.
  const titleLineHeight = externalTitleSize * 1.2;
  const maxTitleLineHeight = titleLineHeight; // Antes era / 2 (para 2 linhas). Para 3 linhas, a de cima sobe 1 inteiro.
  const fontAscender = externalTitleSize;

  const textTopY = centerY - outerRadius - rTextOffset - maxTitleLineHeight - fontAscender;
  const arrowTopY = centerY - outerRadius - arrowYOffset - arrowIconSize;
  const highestElementY = Math.min(textTopY, arrowTopY);

  // O viewBox vai começar no ponto mais alto menos a margem de segurança
  const highestY = highestElementY - topMargin;

  // Define onde cortar embaixo baseado na porcentagem (50% = corta no meio exato do círculo)
  const cutY = centerY + (outerRadius * (visiblePercentage - 0.5) * 2);

  // A altura real que o SVG vai renderizar
  const viewBoxHeight = cutY - highestY;

  return (
    <div className="pt-10 md:pt-12 lg:pt-24 relative w-full max-w-full mx-auto overflow-hidden">
      <div className="absolute inset-0 z-0 flex pointer-events-auto">
        {/* Left Click Zone */}
        <button
          type="button"
          aria-label="Item anterior"
          className="w-1/2 h-full relative group cursor-pointer"
          onClick={handlePrev}
        >
          <svg aria-hidden="true" className="absolute inset-0 w-full h-full opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-500">
            <defs>
              <linearGradient id="grad-left" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#3C95E4" stopOpacity="1" />
                <stop offset="100%" stopColor="#3C95E4" stopOpacity="0" />
              </linearGradient>
              <mask id="mask-left">
                <rect width="100%" height="100%" fill="white" />
                <svg x="50%" y="50%" className="overflow-visible">
                  <g transform="translate(-600, -200) scale(30.5)">
                    <path d="M15 18l-6-6 6-6" fill="none" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                </svg>
              </mask>
            </defs>
            <rect width="100%" height="100%" fill="url(#grad-left)" mask="url(#mask-left)" />
          </svg>
        </button>

        {/* Right Click Zone */}
        <button
          type="button"
          aria-label="Próximo item"
          className="w-1/2 h-full relative group cursor-pointer"
          onClick={handleNext}
        >
          <svg aria-hidden="true" className="absolute inset-0 w-full h-full opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-500">
            <defs>
              <linearGradient id="grad-right" x1="1" y1="0" x2="0" y2="0">
                <stop offset="0%" stopColor="#3C95E4" stopOpacity="1" />
                <stop offset="100%" stopColor="#3C95E4" stopOpacity="0" />
              </linearGradient>
              <mask id="mask-right">
                <rect width="100%" height="100%" fill="white" />
                <svg x="50%" y="50%" className="overflow-visible">
                  <g transform="translate(-100, -200) scale(30.5)">
                    <path d="M9 18l6-6-6-6" fill="none" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                </svg>
              </mask>
            </defs>
            <rect width="100%" height="100%" fill="url(#grad-right)" mask="url(#mask-right)" />
          </svg>
        </button>
      </div>
      {/* Adiciona CSS personalizado para a animação de fade lento que desaparece completamente por um tempo */}
      <style>{`
        @keyframes slowFade {
          0%, 100% { opacity: 1; }
          40%, 60% { opacity: 0; }
        }
        .animate-slow-fade {
          animation: slowFade 7s ease-in-out infinite;
        }
      `}</style>

      {/* 
        O SVG agora calcula automaticamente sua altura baseada no viewBox dinâmico.
        Isso garante que o topo nunca seja cortado, não importa o tamanho do raio!
      */}
      <svg
        viewBox={`0 ${highestY} ${viewBoxSize} ${viewBoxHeight}`}
        className="w-full h-auto drop-shadow-[0_0_30px_rgba(var(--color-secondary),0.15)] block"
      >
        <defs>
          <radialGradient
            id="moon-fade"
            cx="50%"
            cy="50%"
            r="50%"
            fx="50%"
            fy="50%"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="white" />
            <stop offset={`${(innerRadius / outerRadius) * 100}%`} stopColor="white" />
            <stop offset="80%" stopColor="black" />
          </radialGradient>

          <filter id="rough" filterUnits="userSpaceOnUse" x="-2000" y="-2000" width="6000" height="6000">
            <feTurbulence type="fractalNoise" baseFrequency={noiseFrequency} numOctaves="3" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale={noiseScale} xChannelSelector="R" yChannelSelector="G" />
          </filter>

          <clipPath id="moon-clip">
            <circle cx={centerX} cy={centerY} r={moonRadius} />
          </clipPath>

          <mask id="moon-mask">
            <circle cx={centerX} cy={centerY} r={moonRadius} fill="white" />
            <circle cx={centerX} cy={centerY} r={innerRadius} fill="black" />
          </mask>
        </defs>

        <motion.g
          animate={{ rotate: currentRotation }}
          transition={{ duration: 1, ease: [0.25, 0.1, 0.25, 1] }}
          style={{ transformOrigin: `${centerX}px ${centerY}px` }}
        >
          {showOuterCircle && (
            <circle cx={centerX} cy={centerY} r={outerRadius} fill="none" stroke="currentColor" strokeWidth={8} filter="url(#rough)" className="text-secondary" />
          )}

          <g>
            <image
              href="/illustrations/moon_v1.webp"
              x={centerX - moonRadius}
              y={centerY - moonRadius}
              width={moonRadius * 2}
              height={moonRadius * 2}
              clipPath="url(#moon-clip)"
              mask={enableMoonMask ? "url(#moon-mask)" : undefined}
              preserveAspectRatio="xMidYMid slice"
            />
          </g>

          {showInnerCircle && (
            <circle cx={centerX} cy={centerY} r={innerRadius} fill="none" stroke="currentColor" strokeWidth={8} filter="url(#rough)" className="text-secondary" />
          )}

          {sections.map((section, i) => {
            const angleOffset = -90 - (angleStep / 2);
            const startAngleText = i * angleStep + angleOffset;
            const angleRad = (startAngleText * Math.PI) / 180;

            const x1 = +(centerX + innerRadius * Math.cos(angleRad)).toFixed(2);
            const y1 = +(centerY + innerRadius * Math.sin(angleRad)).toFixed(2);
            const x2 = +(centerX + outerRadius * Math.cos(angleRad)).toFixed(2);
            const y2 = +(centerY + outerRadius * Math.sin(angleRad)).toFixed(2);

            const topStartAngle = angleOffset;
            const topEndAngle = topStartAngle + angleStep;
            const startAngleRadOuter = (topStartAngle * Math.PI) / 180;
            const endAngleRadOuter = (topEndAngle * Math.PI) / 180;

            const createArcPath = (radius: number) => {
              const arcStartX = +(centerX + radius * Math.cos(startAngleRadOuter)).toFixed(2);
              const arcStartY = +(centerY + radius * Math.sin(startAngleRadOuter)).toFixed(2);
              const arcEndX = +(centerX + radius * Math.cos(endAngleRadOuter)).toFixed(2);
              const arcEndY = +(centerY + radius * Math.sin(endAngleRadOuter)).toFixed(2);
              const largeArcFlag = angleStep > 180 ? 1 : 0;
              return `M ${arcStartX} ${arcStartY} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${arcEndX} ${arcEndY}`;
            };

            const titleLines = splitTitle(section.externalTitle, maxTitleChars);
            const titleLineHeight = externalTitleSize * 1.2;
            const baseRText = outerRadius + rTextOffset;

            const titlePaths = titleLines.map((line, idx) => {
              let radius = baseRText;
              if (titleLines.length === 2) {
                radius = idx === 0 ? baseRText + (titleLineHeight / 2) : baseRText - (titleLineHeight / 2);
              } else if (titleLines.length === 3) {
                if (idx === 0) radius = baseRText + titleLineHeight;
                else if (idx === 1) radius = baseRText;
                else if (idx === 2) radius = baseRText - titleLineHeight;
              }
              return { line, path: createArcPath(radius) };
            });

            return (
              <g key={`section-${numSections}-${i}`}>
                {showDividers && (
                  <line x1={x1} y1={y1} x2={x2} y2={y2} fill="none" stroke="currentColor" strokeWidth={6} filter="url(#rough)" className="text-secondary" />
                )}

                <g
                  className={`transition-opacity duration-700 ${activeIndex === i ? "opacity-100" : "opacity-0"}`}
                  transform={`rotate(${i * angleStep} ${centerX} ${centerY})`}
                >
                  {titlePaths.map((titleInfo, lineIndex) => (
                    <g key={`title-${i}-line-${lineIndex}`}>
                      <path id={`arc-${numSections}-${i}-line-${lineIndex}`} d={titleInfo.path} fill="none" />
                      <text style={{ fontSize: externalTitleSize }} className="font-headline fill-current text-[color:var(--color-text-on-image-dark)] tracking-wider drop-shadow-md">
                        <textPath href={`#arc-${numSections}-${i}-line-${lineIndex}`} startOffset="50%" textAnchor="middle">
                          {titleInfo.line}
                        </textPath>
                      </text>
                    </g>
                  ))}
                </g>
              </g>
            );
          })}

          <foreignObject x={0} y={0} width={viewBoxSize} height={viewBoxSize} className="overflow-visible pointer-events-none">
            <div className="relative w-full h-full pointer-events-none">
              {sections.map((section, i) => {
                const angleOffset = -90 - (angleStep / 2);
                const startAngleText = i * angleStep + angleOffset;
                const midAngle = startAngleText + angleStep / 2;
                const midAngleRad = (midAngle * Math.PI) / 180;

                const textX = centerX + internalTextOffset * Math.cos(midAngleRad);
                const textY = centerY + internalTextOffset * Math.sin(midAngleRad);
                const textRotation = midAngle + 90;

                return (
                  <div
                    key={`internal-text-${i}`}
                    className={`absolute transition-opacity duration-700 pointer-events-none ${activeIndex === i ? 'opacity-100' : 'opacity-0'}`}
                    style={{
                      left: textX - internalTextWidth / 2,
                      top: textY - internalTextWidth / 2,
                      width: internalTextWidth,
                      height: internalTextWidth,
                      transform: `rotate(${textRotation}deg)`,
                      transformOrigin: "center"
                    }}
                  >
                    <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-2">
                      {Array.isArray(section.internalText) ? (
                        section.internalText.map((paragraph, idx) => (
                          <p
                            key={idx}
                            style={{ fontSize: internalTextSize }}
                            className={`w-full text-[color:var(--color-text-on-image-dark)] font-body text-on-surface-variant font-medium leading-relaxed ${paragraph.length < 50 ? 'text-center' : 'text-justify'
                              }`}
                          >
                            {paragraph}
                          </p>
                        ))
                      ) : (
                        <p
                          style={{ fontSize: internalTextSize }}
                          className={`w-full text-[color:var(--color-text-on-image-dark)] font-body text-on-surface-variant font-medium leading-relaxed ${(section.internalText as string).length < 50 ? 'text-center' : 'text-justify'
                            }`}
                        >
                          {section.internalText as string}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </foreignObject>
        </motion.g>
      </svg>
    </div>
  );
}
