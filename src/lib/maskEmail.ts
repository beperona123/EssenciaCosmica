const MASK = '***';

/**
 * An e-mail address shortened so a reader recognises it without learning it:
 * the first two characters of the local part (one, when it is that short),
 * the first character of the domain, and the domain's suffix
 * (`ana.souza@gmail.com` → `an***@g***.com`). Used where the address goes to
 * someone who should not see it in full, like the "e-mail alterado" notice.
 */
export function maskEmail(email: string): string {
  const normalised = email.trim().toLowerCase();
  const at = normalised.lastIndexOf('@');
  if (at <= 0 || at === normalised.length - 1) return MASK;

  const local = normalised.slice(0, at);
  const domain = normalised.slice(at + 1);
  const dot = domain.indexOf('.');
  const label = dot === -1 ? domain : domain.slice(0, dot);
  const suffix = dot === -1 ? '' : domain.slice(dot);

  const visibleLocal = local.slice(0, local.length > 2 ? 2 : 1);
  return `${visibleLocal}${MASK}@${label.slice(0, 1)}${MASK}${suffix}`;
}
