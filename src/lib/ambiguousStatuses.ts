/**
 * Provider statuses that do not say whether a checkout payment went through: request timeout and
 * "already bought". The dispatch does not treat any other refusal as ambiguous.
 */
export const AMBIGUOUS_CHECKOUT_STATUSES: ReadonlySet<number> = new Set([408, 409]);
