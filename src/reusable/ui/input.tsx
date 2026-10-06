import * as React from "react"

import { cn } from "@/lib/utils"
import { cva, type VariantProps } from "class-variance-authority"


const inputVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-regular ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-text",
  {
    variants: {
      variant: {
        default: "flex h-8 lg:h-10 w-full rounded-md border border-white bg-transparent text-white px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 text-xs md:text-sm",

        onLightBG: "flex h-8 lg:h-10 w-full rounded-md border border-surface-container bg-transparent text-black px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 text-xs md:text-sm",

        // A saved value in a quiet outline: readable at full contrast, still
        // focusable and announced (pair with `readOnly`, never `disabled`).
        // The outline says the value can be edited from its section.
        readOnlyView: "flex h-10 w-full rounded-[var(--radius)] border border-umber/35 bg-transparent text-umber px-3 py-2 text-base md:text-sm cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary focus-visible:ring-offset-2 focus-visible:ring-offset-surface",

        // The same field while its section is being edited: lifted off the
        // surface into a translucent, bordered input.
        editOnLight: "flex h-10 w-full rounded-[var(--radius)] border border-umber bg-pure-white/60 backdrop-blur-sm text-umber px-3 py-2 text-base md:text-sm placeholder:text-umber/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50",
      }
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement>,
  VariantProps<typeof inputVariants> {
  asChild?: boolean
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(inputVariants({ variant, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input, inputVariants }
