import { z } from 'zod';

const ONE_OR_THE_OTHER = 'Informe o número do pedido na SuperFrete, ou a transportadora e o código de rastreio.';

/**
 * Body of `POST /api/admin/orders/[id]/dispatch-external` ("Despachei por
 * fora", `manual-fulfilment` D4): either the SuperFrete order id of a label
 * bought in its panel/app (preferred: tracking keeps working), or a carrier
 * and tracking code. Shared by the route and the admin dialog.
 */
export const dispatchExternalSchema = z.union(
  [
    z.object({ superfreteOrderId: z.string().trim().min(1, ONE_OR_THE_OTHER) }).strict(),
    z
      .object({
        carrier: z.string().trim().min(1, 'Informe a transportadora.'),
        trackingCode: z.string().trim().min(1, 'Informe o código de rastreio.'),
      })
      .strict(),
  ],
  { error: ONE_OR_THE_OTHER },
);

export type DispatchExternalInput = z.infer<typeof dispatchExternalSchema>;
