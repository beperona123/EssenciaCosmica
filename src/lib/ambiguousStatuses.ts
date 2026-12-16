// Status de provedor que não confirmam se o pagamento passou (timeout e duplicidade de compra)
export const AMBIGUOUS_CHECKOUT_STATUSES: ReadonlySet<number> = new Set([408, 409]);
