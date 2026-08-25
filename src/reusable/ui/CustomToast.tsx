import React from 'react';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { Typography } from '@/reusable/ui/typography';
import { CircleCheck, Info, CircleX, CircleAlert, X } from 'lucide-react';
import { toast as sonnerToast } from 'sonner';
import { cn } from '@/lib/utils';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

interface CustomToastProps {
  id: string | number;
  title: React.ReactNode;
  description?: React.ReactNode;
  type?: ToastType;
}

const icons = {
  success: <CircleCheck className="h-6 w-6 text-white" />,
  error: <CircleX className="h-6 w-6 text-white" />,
  info: <Info className="h-6 w-6 text-white" />,
  warning: <CircleAlert className="h-6 w-6 text-white" />,
};

const bgColors: Record<ToastType, string> = {
  success: "bg-green-900/80",
  error: "bg-red-800/70",
  info: "bg-surface-container/80",
  warning: "bg-yellow-600/80",
}

export function CustomToast({ id, title, description, type = 'info' }: CustomToastProps) {
  return (
    <RoughCard
      noiseScale={20}
      noiseFrequency={0.02}
      containerClassName="w-[90vw] md:w-[500px] h-auto flex pointer-events-auto"
      className="p-6"
      backgroundContent={
        <>
          {/* Texture Background */}
          <div
            className="absolute inset-0 z-0 pointer-events-none"
            style={{
              backgroundImage: "url('/images/Cloth_Tile_Texture.png')",
              backgroundRepeat: "repeat",
              backgroundSize: "600px"
            }}
          />
          {/* Color Overlay with Mix Blend */}
          <div className={`absolute inset-0 z-0 pointer-events-none mix-blend-multiply ${bgColors[type] || "bg-surface-container/80"}`} />
        </>
      }
    >
      <div className="flex items-start gap-4">
        {/* Ícone */}
        <div className="flex-shrink-0 mt-1">
          {icons[type]}
        </div>

        {/* Conteúdo */}
        <div className="flex-1 flex flex-col pt-1">
          <Typography variant="body" color="dark-bg" className="text-base md:text-md leading-tight">
            {title}
          </Typography>
          {description && (
            <Typography variant="body" color="dark-bg" className="opacity-80 text-xs md:text-base mt-1 leading-snug">
              {description}
            </Typography>
          )}
        </div>

        {/* Botão de Fechar */}
        <button
          onClick={() => sonnerToast.dismiss(id)}
          className="flex-shrink-0 p-1 text-white/70 hover:text-white transition-colors cursor-pointer"
          aria-label="Fechar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </RoughCard>
  );
}
