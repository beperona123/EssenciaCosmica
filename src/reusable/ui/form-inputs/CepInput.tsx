import React from 'react';
import { IMaskInput } from 'react-imask';
import { cn } from '@/lib/utils';
import { inputVariants } from '@/reusable/ui/input';
import { type VariantProps } from 'class-variance-authority';

interface MaskedInputProps extends React.InputHTMLAttributes<HTMLInputElement>, VariantProps<typeof inputVariants> {
  onAccept?: (value: string, maskRef: any, e: any) => void;
}

export const CepInput = React.forwardRef<HTMLInputElement, MaskedInputProps>(
  ({ onAccept, className, variant, ...props }, ref) => {
    return (
      <IMaskInput
        mask="00000-000"
        onAccept={onAccept}
        {...(props as any)}
        inputRef={ref as any}
        className={cn(inputVariants({ variant, className }))}
      />
    );
  }
);
CepInput.displayName = 'CepInput';
