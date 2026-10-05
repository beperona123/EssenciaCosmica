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
        timer: "font-body text-sm lg:text-base tabular-nums"
      },
      color: {
        default: "text-on-surface",
        "light-bg": "text-[color:var(--color-text-on-image-light)]",
        "dark-bg": "text-[color:var(--color-text-on-image-dark)]",
        "highlight-light-bg": "text-[color:var(--color-secondary-container)]",
        inherit: "text-inherit",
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
