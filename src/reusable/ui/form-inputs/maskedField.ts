/**
 * Props for a masked input (`CpfInput`, `PhoneInput`, `CepInput`) bound to a
 * react-hook-form field: the form takes its value from the mask's `onAccept`
 * — after re-masking — instead of the raw `onChange`, which fires first and
 * leaves the form a keystroke behind the field (worst with the phone's
 * dynamic mask; the CEP autofill needs the 8th digit to land in the form).
 */
export function maskedField<F extends { onChange: (value: string) => void }>(field: F) {
  const { onChange, ...rest } = field;
  return { ...rest, onAccept: (value: string) => onChange(value) };
}
