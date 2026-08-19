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
        h1: "font-headline text-5xl lg:text-6xl drop-shadow-md",
        h2: "font-headline text-4xl md:text-5xl",
        h3: "font-headline text-3xl md:text-4xl",
        h4: "font-headline text-2xl md:text-3xl",
        body: "font-body font-light text-[1rem] lg:text-[1.2rem]",
        label: "font-label text-sm uppercase tracking-widest text-primary",
        footerLink: "font-label text-xs uppercase tracking-widest text-on-surface hover:text-secondary transition-colors duration-300",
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
      color: "default",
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
    const Comp = (asChild ? Slot : Tag) as any
    return (
      <Comp
        className={cn(typographyVariants({ variant, color, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Typography.displayName = "Typography"

export { Typography, typographyVariants }
