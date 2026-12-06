import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { motion } from "framer-motion"
import { Loader2 } from "lucide-react"
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-[var(--radius)] text-sm font-regular ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-[image:var(--button-gradient)] shadow-[var(--button-shadow)] text-[color:var(--button-text-color)] hover:opacity-90",
        destructive:
          "bg-error text-white hover:bg-error/90",
        success: "bg-success-on-surface text-white hover:bg-success-on-surface/90",
        outline:
          "border border-primary transition-colors duration-400 hover:bg-primary hover:text-white bg-white/5",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 cursor-pointer",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline cursor-pointer",
        auth: "bg-primary-container/90 hover:bg-primary-container text-white flex justify-center items-center",
        modal: "bg-black/70 hover:bg-black text-white cursor-pointer",
        main: "bg-primary shadow-[var(--button-shadow)] text-[color:var(--button-text-color)] font-light hover:scale-101  transition-all duration-400 hover:shadow-[0_20px_40px_rgba(255,255,255,0.2)] cursor-pointer  ease-in-out",
        header: "bg-secondary text-pure-white hover:bg-fuchsia-600  cursor-pointer text-sm font-label tracking-widest uppercase",
        // Design-system tokens with WCAG AA contrast (the old gray-300 on gray-400 failed it).
        disabled: "bg-surface-container font-light text-on-surface !cursor-default",
        integration: "text-black w-full bg-gray-200 transition-colors flex items-center justify-center gap-3 tracking-wide hover:bg-white",
        headerDropdown: "transition-colors font-thin bg-gray-200 duration-600 tex-black hover:text-secondary-container hover:bg-white",
        subtleHighlight: "bg-secondary-container/70 hover:bg-secondary-container text-white cursor-pointer",
        // Home premium: quiet, tactile CTA. Press = scale(0.97) via `ec-press`.
        ritual: "ec-press group bg-on-surface text-surface-container font-label uppercase tracking-[0.22em] hover:bg-pure-white",
        ritualDark: "ec-press group bg-surface-container text-on-surface font-label uppercase tracking-[0.22em] hover:bg-umber",
        ritualGhost: "ec-press group border border-current text-current font-label uppercase tracking-[0.22em] hover:bg-on-surface hover:text-surface-container"
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3",
        lg: "text-base lg:text-lg py-6 px-6 w-full",
        icon: "h-10 w-10",
        auth: "text-base lg:text-lg max-w-2xl w-full py-2 md:py-6",
        modal: "max-w-sm w-full text-md py-6",
        main: "px-4 py-4 md:px-10 md:py-10 text-xl lg:text-3xl",
        header: "text-sm lg:text-lg max-w-[80%] sm:max-w-[60%] lg:max-w-[80%] w-full h-12 px-4",
        integration: "w-full px-4 py-3",
        ritual: "h-14 pl-7 pr-5 text-[0.72rem] md:text-xs gap-4"
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
  VariantProps<typeof buttonVariants> {
  asChild?: boolean
  isLoading?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, isLoading, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"

    if (asChild) {
      return (
        <Comp
          className={cn(buttonVariants({ variant, size, className }))}
          ref={ref}
          disabled={disabled}
          {...props}
        >
          {children}
        </Comp>
      )
    }

    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }), isLoading && "relative pointer-events-none")}
        ref={ref}
        disabled={isLoading || disabled}
        aria-busy={isLoading ? true : undefined}
        {...props}
      >
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: "linear" }}>
              <Loader2 className="w-5 h-5" />
            </motion.div>
          </div>
        )}
        <span className={cn("flex items-center justify-center gap-2", isLoading && "opacity-0 pointer-events-none")}>
          {children}
        </span>
      </Comp>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
