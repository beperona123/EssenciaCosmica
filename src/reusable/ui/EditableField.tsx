"use client";

import React from 'react';
import { Input, type InputProps } from '@/reusable/ui/input';
import { CpfInput } from '@/reusable/ui/form-inputs/CpfInput';
import { PhoneInput } from '@/reusable/ui/form-inputs/PhoneInput';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { StateSelect, type StateSelectProps } from '@/reusable/ui/form-inputs/StateSelect';
import { useEditableSection } from '@/reusable/ui/EditableSection';
import {
  FormChangedMark,
  FormControl,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

/**
 * Field pieces for an `EditableSection`: each input takes the section's state
 * (read-only text in view, lifted input in edit), and the item puts the
 * "alterado" mark next to its label.
 */

/**
 * A masked input wired for react-hook-form: the form gets its value from the
 * mask's `onAccept` (after re-masking), not the raw `onChange` — otherwise a
 * dynamic mask like the phone's leaves the form one keystroke behind the
 * field ("(11) 9888-8777" while the field shows "(11) 98888-7777").
 */
type MaskedProps = Omit<React.ComponentProps<typeof CpfInput>, 'onChange' | 'onAccept'> & {
  onChange?: (value: string) => void;
};

function editableMasked(Component: typeof CpfInput, displayName: string) {
  const Masked = React.forwardRef<HTMLInputElement, MaskedProps>(({ onChange, ...props }, ref) => {
    const { fieldProps } = useEditableSection();
    return <Component ref={ref} {...fieldProps} {...props} onAccept={(value) => onChange?.(value)} />;
  });
  Masked.displayName = displayName;
  return Masked;
}

export const EditableInput = React.forwardRef<HTMLInputElement, InputProps>((props, ref) => {
  const { fieldProps } = useEditableSection();
  return <Input ref={ref} {...fieldProps} {...props} />;
});
EditableInput.displayName = 'EditableInput';

export const EditableCpfInput = editableMasked(CpfInput, 'EditableCpfInput');
export const EditablePhoneInput = editableMasked(PhoneInput, 'EditablePhoneInput');
export const EditableCepInput = editableMasked(CepInput, 'EditableCepInput');

/** The UF selector in the section's state: read-only text in view (or when the CEP locked it). */
export const EditableStateSelect = React.forwardRef<HTMLSelectElement | HTMLInputElement, StateSelectProps>(
  ({ locked, ...props }, ref) => {
    const { fieldProps } = useEditableSection();
    return <StateSelect ref={ref} variant={fieldProps.variant} locked={locked || fieldProps.readOnly} {...props} />;
  },
);
EditableStateSelect.displayName = 'EditableStateSelect';

interface EditableFieldItemProps {
  label: string;
  className?: string;
  /** See `FormControl`: a lock plus a note for assistive tech. */
  locked?: boolean;
  lockedNote?: string;
  /** The single input; it receives the label/description/error wiring. */
  children: React.ReactElement;
}

/** Label + "alterado" mark, the input, and its error — inside a `FormField`. */
export function EditableFieldItem({ label, className, locked, lockedNote, children }: EditableFieldItemProps) {
  return (
    <FormItem className={className ?? 'text-umber'}>
      <div className="flex items-center gap-3">
        <FormLabel className="font-label text-umber">{label}</FormLabel>
        <FormChangedMark />
      </div>
      <FormControl locked={locked} lockedNote={lockedNote}>{children}</FormControl>
      <FormMessage className="text-error" />
    </FormItem>
  );
}
