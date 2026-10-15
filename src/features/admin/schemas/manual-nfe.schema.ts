import { z } from 'zod';

/** Upload limits for an NF-e issued outside the system (`manual-fulfilment` D2). */
export const MANUAL_NFE_MAX_XML_BYTES = 1024 * 1024;
export const MANUAL_NFE_MAX_DANFE_BYTES = 5 * 1024 * 1024;

const XML_CONTENT_TYPES = new Set(['text/xml', 'application/xml']);

/** Some systems send an XML with no content type; then the extension decides. */
function isXmlFile(file: File): boolean {
  return XML_CONTENT_TYPES.has(file.type) || (file.type === '' && file.name.toLowerCase().endsWith('.xml'));
}

/**
 * The multipart body of `POST`/`PUT /api/admin/orders/[id]/nfe/manual`: the
 * authorized NF-e XML and its DANFE PDF. Shared by the route and the admin
 * order page.
 */
export const manualNfeUploadSchema = z.object({
  xml: z
    .instanceof(File, { message: 'Envie o XML da NF-e.' })
    .refine((file) => file.size > 0, 'O XML da NF-e está vazio.')
    .refine((file) => file.size <= MANUAL_NFE_MAX_XML_BYTES, 'O XML da NF-e deve ter no máximo 1 MB.')
    .refine(isXmlFile, 'O arquivo da NF-e deve ser um XML.'),
  // Required: the buyer receives the DANFE, never the XML (manual-fulfilment D2).
  danfe: z
    .instanceof(File, { message: 'Envie também o DANFE em PDF.' })
    .refine((file) => file.size > 0, 'O DANFE está vazio.')
    .refine((file) => file.size <= MANUAL_NFE_MAX_DANFE_BYTES, 'O DANFE deve ter no máximo 5 MB.')
    .refine((file) => file.type === 'application/pdf', 'O DANFE deve ser um PDF.'),
});

export type ManualNfeUpload = z.infer<typeof manualNfeUploadSchema>;
