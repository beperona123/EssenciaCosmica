import React from 'react';
import { IMaskInput } from 'react-imask';
import { cn } from '@/lib/utils';
import { inputVariants } from '@/reusable/ui/input';
import { type VariantProps } from 'class-variance-authority';

interface MaskedInputProps extends React.InputHTMLAttributes<HTMLInputElement>, VariantProps<typeof inputVariants> {
  onAccept?: (value: string, maskRef: unknown, e: unknown) => void;
}

export const PhoneInput = React.forwardRef<HTMLInputElement, MaskedInputProps>(
  ({ onAccept, className, variant, ...props }, ref) => {
    return (
      <IMaskInput
        mask={[
          { mask: '(00) 0000-0000' },
          { mask: '(00) 00000-0000' }
        ]}
        onAccept={onAccept}
        {...(props as Record<string, unknown>)}
        inputRef={ref as React.Ref<HTMLInputElement>}
        className={
          // No variant: the original dark-page look the auth forms are styled from.
          variant
            ? cn(inputVariants({ variant }), className)
            : cn(
                "flex h-10 w-full rounded-md border border-white bg-transparent text-white px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
                className
              )
        }
      />
    );
  }
);
PhoneInput.displayName = 'PhoneInput';
