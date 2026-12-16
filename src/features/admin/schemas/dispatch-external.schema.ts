import { z } from 'zod';

const ONE_OR_THE_OTHER = 'Informe o número do pedido na SuperFrete, ou a transportadora e o código de rastreio.';

// Aceita superfreteOrderId (mantém rastreio automático) ou transportadora + código manual; compartilhado entre rota e UI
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
