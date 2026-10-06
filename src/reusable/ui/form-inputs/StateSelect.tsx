import React from 'react';
import { ChevronDown } from 'lucide-react';
import { type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { inputVariants } from '@/reusable/ui/input';
import { BRAZILIAN_STATES, stateName } from '@/lib/constants/brazilian-states';

type SelectAttributes = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'>;

export interface StateSelectProps extends SelectAttributes, VariantProps<typeof inputVariants> {
  value?: string;
  onChange?: (uf: string) => void;
  /** Set by the CEP lookup: the state is shown as read-only text. */
  locked?: boolean;
}

const label = (uf: string) => `${uf} — ${stateName(uf)}`;

/**
 * The UF of an address, chosen from the 27 federative units only
 * (`address-cep-autofill`). A native `<select>`: phones open their own picker,
 * and the browser's address autofill fills it (`address-level1`).
 */
export const StateSelect = React.forwardRef<HTMLSelectElement | HTMLInputElement, StateSelectProps>(
  ({ value = '', onChange, locked = false, variant, className, ...props }, ref) => {
    if (locked) {
      // Same element contract as an input in view mode: readable, focusable,
      // announced — never `disabled`.
      const { id, name, onBlur, ...aria } = props;
      return (
        <input
          ref={ref as React.Ref<HTMLInputElement>}
          id={id}
          name={name}
          onBlur={onBlur as unknown as React.FocusEventHandler<HTMLInputElement>}
          readOnly
          value={value ? label(value) : ''}
          aria-describedby={aria['aria-describedby']}
          aria-invalid={aria['aria-invalid']}
          className={cn(inputVariants({ variant }), 'cursor-default', className)}
        />
      );
    }

    return (
      <div className="relative w-full">
        <select
          ref={ref as React.Ref<HTMLSelectElement>}
          autoComplete="address-level1"
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
          className={cn(inputVariants({ variant }), 'appearance-none pr-9 cursor-pointer', className)}
          {...props}
        >
          <option value="" disabled>
            Selecione o estado
          </option>
          {BRAZILIAN_STATES.map(({ uf }) => (
            // Native option lists render on the OS's light surface.
            <option key={uf} value={uf} className="text-umber">
              {label(uf)}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 opacity-70" />
      </div>
    );
  },
);
StateSelect.displayName = 'StateSelect';
