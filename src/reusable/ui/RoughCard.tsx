import React, { useId } from 'react';
import { cn } from '@/lib/utils';

export interface RoughCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  containerClassName?: string;
  noiseFrequency?: number;
  noiseScale?: number;
  backgroundContent?: React.ReactNode;
  borderScale?: number;
  showShadow?: boolean;
}

export function RoughCard({
  children,
  className,
  containerClassName,
  noiseFrequency = 0.04,
  noiseScale = 10,
  backgroundContent,
  borderScale = 1.005,
  showShadow = true,
  ...props
}: RoughCardProps) {
  const filterId = useId().replace(/:/g, '');

  return (
    <div className={cn("relative", containerClassName)} {...props}>
      <svg className="absolute w-0 h-0" aria-hidden="true">
        <defs>
          <filter id={`rough-${filterId}`} x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency={noiseFrequency}
              numOctaves="3"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale={noiseScale}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      {/* Background container with drop shadow */}
      <div
        className="absolute inset-0 pointer-events-none z-0"
        style={{
          filter: showShadow ? "drop-shadow(0 20px 25px rgba(0, 0, 0, 0.15)) drop-shadow(0 8px 10px rgba(0, 0, 0, 0.1))" : "none"
        }}
      >
        {/* White background layer (border effect) */}
        <div
          className="absolute inset-0 bg-gray-200 origin-center"
          style={{
            filter: `url(#rough-${filterId})`,
            transform: `scale(${borderScale})`
          }}
        />

        {/* Main background layer */}
        <div
          className="absolute inset-0 origin-center bg-white"
          style={{ filter: `url(#rough-${filterId})` }}
        >
          {backgroundContent || (
            <div className="w-full h-full bg-surface" />
          )}
        </div>
      </div>

      {/* Content layer (unaffected by filter) */}
      <div className={cn("relative z-10 w-full", className)}>
        {children}
      </div>
    </div>
  );
}
