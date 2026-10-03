/**
 * A field the buyer can't change here — city/UF locked by the CEP, the account
 * e-mail. Recessed rather than outlined: a darker layer, no border, muted text,
 * room for the lock `FormControl` draws inside it. Text stays at 75% so it keeps
 * 4.5:1 on each surface (measured: 4.97:1 light, 5.4:1 on the dark card).
 */
export const LOCKED_FIELD_CLASS = {
  /** `/perfil` and checkout, on the light surface. */
  light: 'bg-umber/8 border-transparent text-umber/75 pr-9 cursor-default',
  /** The dark sign-up and `/completar-perfil` card. */
  dark: 'bg-black/15 border-transparent text-white/75 pr-9 cursor-default',
} as const;
