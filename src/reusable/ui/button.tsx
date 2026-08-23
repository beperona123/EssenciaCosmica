import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-regular ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-[image:var(--button-gradient)] shadow-[var(--button-shadow)] text-[color:var(--button-text-color)] hover:opacity-90",
        destructive:
          "bg-red-400 text-white hover:bg-red-500",
        success: "bg-success text-white hover:bg-success/90",
        outline:
          "border border-input bg-background transition-colors duration-300 ease-in-out hover:bg-white/30 hover:text-accent-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 cursor-pointer",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline cursor-pointer",
        auth: "bg-primary-container/90 hover:bg-primary-container text-white rounded-full flex justify-center items-center",
        modal: "bg-black/70 hover:bg-black text-white rounded-md cursor-pointer",
        main: "bg-primary shadow-[var(--button-shadow)] text-[color:var(--button-text-color)] font-light rounded-full  hover:scale-105  transition-all duration-600 hover:shadow-[0_20px_40px_rgba(255,255,255,0.2)] cursor-pointer  ease-in-out",
        header: "bg-secondary text-pure-white hover:bg-fuchsia-600  cursor-pointer text-sm font-label tracking-widest uppercase rounded-full",
        disabled: "bg-gray-400 font-light text-gray-300 !cursor-default",
        integration: "text-black w-full bg-gray-200 transition-colors flex items-center justify-center gap-3 rounded-full tracking-wide hover:bg-white",
        headerDropdown: "transition-colors font-thin bg-gray-200 duration-600 tex-black hover:text-secondary-container text-sm lg:text-lg hover:bg-white"
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8 w-full",
        icon: "h-10 w-10",
        auth: "text-base lg:text-lg max-w-2xl w-full py-2 md:py-6",
        modal: "max-w-sm w-full text-md py-6",
        main: "px-4 py-4 md:px-10 md:py-10 text-xl lg:text-3xl",
        header: "max-w-[80%] sm:max-w-[60%] lg:max-w-[80%] w-full h-12 px-4",
        integration: "w-full px-4 py-3"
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
