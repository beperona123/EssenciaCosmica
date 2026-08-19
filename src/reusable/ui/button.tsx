import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[image:var(--button-gradient)] shadow-[var(--button-shadow)] text-[color:var(--button-text-color)] hover:opacity-90 cursor-pointer",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 cursor-pointer",
        outline:
          "border border-input bg-background hover:bg-accent hover:text-accent-foreground cursor-pointer",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 cursor-pointer",
        ghost: "hover:bg-accent hover:text-accent-foreground cursor-pointer",
        link: "text-primary underline-offset-4 hover:underline cursor-pointer",
        auth: "bg-primary/90 hover:bg-primary text-white rounded-full flex justify-center items-center cursor-pointer",
        modal: "bg-primary/90 hover:bg-primary text-white rounded-md cursor-pointer",
        main: "bg-primary shadow-[var(--button-shadow)] text-[color:var(--button-text-color)] font-light rounded-full  hover:scale-105  transition-all duration-600 hover:shadow-[0_20px_40px_rgba(255,255,255,0.2)] cursor-pointer  ease-in-out",
        header: "bg-secondary text-pure-white hover:bg-fuchsia-600  cursor-pointer text-sm font-label tracking-widest uppercase rounded-full",
        disabled: "bg-[image:var(--button-gradient)] shadow-[var(--button-shadow)] text-[color:var(--button-text-color)]",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-10 w-10",
        auth: "text-lg w-full py-8",
        modal: "w-full text-md py-6",
        main: "px-4 py-4 md:px-10 md:py-10 text-xl lg:text-3xl",
        header: "w-full h-12",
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
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
