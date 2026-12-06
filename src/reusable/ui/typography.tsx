import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const typographyVariants = cva(
  "",
  {
    variants: {
      variant: {
        hero: "font-headline text-4xl md:text-5xl lg:text-6xl min-[120rem]:text-8xl mb-6 leading-tight",
        subhero: "max-w-[85%] md:w-full font-body font-light opacity-90 text-sm md:text-lg min-[120rem]:text-3xl mb-10",
        h1: "font-headline font-semibold text-3xl lg:text-4xl drop-shadow-md",
        h2: "font-headline font-semibold text-xl md:text-2xl",
        h3: "font-headline font-semibold text-lg md:text-xl",
        h4: "font-headline font-semibold text-md md:text-lg",
        body: "font-body font-light text-sm lg:text-[1.2rem]",
        label: "font-label text-sm uppercase tracking-widest text-primary",
        footerLink: "font-label text-xs uppercase tracking-widest text-on-surface hover:text-secondary transition-colors duration-300",
        subtleLink: "text-xs md:text-base !text-white hover:underline font-label tracking-wide cursor-pointer",
        headerLabel: "text-white font-body text-sm lg:text-lg",
        navLink: "font-body font-light text-lg lg:text-2xl transition-colors tracking-widest cursor-pointer text-shadow-md/60 hover:text-shadow-[0_0_12px_var(--color-surface)]",
        sidebarMenuHeader: "text-left tracking-wide text-xl md:text-xl font-medium",
        sidebarMenuLink: "text-sm",
        profileSectionTitle: "font-headline text-2xl lg:text-3xl font-medium tracking-wide",
        amount: "font-body font-medium text-2xl lg:text-3xl tabular-nums",
        timer: "font-body text-sm lg:text-base tabular-nums",
        // Home premium: an editorial scale.
        display: "font-headline font-normal text-[clamp(2.35rem,6.2vw,5.75rem)] leading-[0.98] tracking-[-0.02em]",
        displaySm: "font-headline font-normal text-[clamp(1.9rem,3.8vw,3.4rem)] leading-[1.04] tracking-[-0.015em]",
        statement: "font-[family-name:var(--font-cormorant-garamond)] font-normal text-[clamp(1.9rem,4.4vw,4.1rem)] leading-[1.08] tracking-[-0.01em]",
        editorial: "font-[family-name:var(--font-cormorant-garamond)] italic font-normal tracking-normal",
        eyebrow: "font-label text-[0.68rem] md:text-xs uppercase tracking-[0.28em]",
        lede: "font-body font-light text-base md:text-lg leading-relaxed max-w-[42ch]",
        prose: "font-body font-light text-[0.95rem] md:text-base leading-[1.75] max-w-[58ch]",
        numeral: "font-[family-name:var(--font-cormorant-garamond)] italic text-xl md:text-2xl tabular-nums",
        noteName: "font-headline text-2xl md:text-3xl lg:text-4xl tracking-[-0.01em]",
        stepTitle: "font-headline text-xl md:text-2xl lg:text-[1.75rem] leading-snug tracking-[-0.01em]",
        question: "font-body font-normal text-base md:text-lg lg:text-xl leading-snug"
      },
      color: {
        default: "text-on-surface",
        "light-bg": "text-[color:var(--color-text-on-image-light)]",
        "dark-bg": "text-[color:var(--color-text-on-image-dark)]",
        "highlight-light-bg": "text-[color:var(--color-secondary-container)]",
        inherit: "text-inherit",
        muted: "text-on-surface/65",
        "muted-light-bg": "text-[color:var(--color-text-on-image-light)]/65",
        accent: "text-tertiary-container",
        "accent-light-bg": "text-secondary-container",
      }
    },
    defaultVariants: {
      variant: "body",
      color: "light-bg",
    },
  }
)

export interface TypographyProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "color">,
  VariantProps<typeof typographyVariants> {
  asChild?: boolean
  as?: React.ElementType
}

/**
 * O componente Typography centraliza todos os estilos de texto usando CVA.
 * 
 * Como a tag HTML muda (às vezes é h1, p, span), você pode usar a prop `as`
 * para definir qual tag renderizar, ou usar `asChild` para mesclar os 
 * estilos com a tag filha direta (útil para links).
 */
const Typography = React.forwardRef<HTMLElement, TypographyProps>(
  ({ className, variant, color, asChild = false, as: Tag = "p", ...props }, ref) => {
    // Se asChild for true, o Radix Slot repassa as propriedades para o elemento filho
    const Comp = (asChild ? Slot : Tag) as React.ElementType<React.ComponentProps<'div'>>

    return (
      <Comp
        className={cn(typographyVariants({ variant, color, className }))}
        ref={ref as React.Ref<HTMLDivElement>}
        {...props}
      />
    )
  }
)
Typography.displayName = "Typography"

export { Typography, typographyVariants }
