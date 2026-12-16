import { z } from 'zod';
import { productCreateSchema, productUpdateSchema } from '@/features/admin/schemas/product.schema';
import { categoryCreateSchema, categoryUpdateSchema } from '@/features/admin/schemas/category.schema';
import { createMediaSchema, updateMediaSchema } from '@/features/admin/schemas/productMedia.schema';
import { dispatchExternalSchema } from '@/features/admin/schemas/dispatch-external.schema';
import { manualNfeUploadSchema } from '@/features/admin/schemas/manual-nfe.schema';
import { shippingSingleUpdateSchema } from '@/features/admin/schemas/shipping.schema';
import { backendRegisterSchema, loginSchema } from '@/schemas/auth.schema';

/**
 * Converts a Zod v4 schema into an OpenAPI 3.1-compatible JSON Schema object,
 * stripping `$schema` so it embeds cleanly under `components.schemas` or inline.
 */
export function zodToOpenApiSchema(schema: z.ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = raw;
  void _ignored;
  return rest;
}

export const errorResponseSchema = z.object({
  error: z.string().describe('Mensagem de erro amigável em PT-BR.'),
  code: z.string().optional().describe('Código máquina opcional do erro (ex.: PRICE_CHANGED, OTP_EXPIRED).'),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1).describe('Número da página (padrão 1).'),
  limit: z.coerce.number().int().min(1).max(100).default(20).describe('Itens por página (máximo 100).'),
});

export const cartReservationItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
});

export const cartReservationBodySchema = z.object({
  items: z.array(cartReservationItemSchema),
});

export const shippingQuoteBodySchema = z.object({
  cep: z.string().min(8).describe('CEP de destino (8 dígitos, com ou sem hífen).'),
  items: z.array(cartReservationItemSchema).min(1),
});

export const orderQuoteBodySchema = z.object({
  lines: z.array(cartReservationItemSchema).min(1),
  couponCodes: z.array(z.string()).default([]),
  shippingServiceId: z.number().int().optional(),
  cep: z.string().optional(),
});

export const createOrderBodySchema = z.object({
  addressId: z.string().min(1),
  couponCodes: z.array(z.string()).default([]),
  lines: z.array(cartReservationItemSchema).min(1),
  shippingServiceId: z.number().int(),
  expectedTotal: z.number().nonnegative(),
  cpf: z.string().optional(),
});

export const otpRequestSchema = z.object({
  email: z.string().email(),
});

export const otpVerifySchema = z.object({
  email: z.string().email(),
  code: z.string().length(6),
});

export const resetPasswordBodySchema = z.object({
  resetToken: z.string().min(1),
  newPassword: z.string().min(8),
});

export const adminRequestOtpBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const adminVerifyOtpBodySchema = z.object({
  email: z.string().email(),
  code: z.string().length(6),
});

export const batchMutationSchema = z.object({
  productId: z.string().min(1),
  name: z.string().min(1),
  price: z.number().positive(),
  initialStock: z.number().int().nonnegative(),
  status: z.string().optional(),
  launchAt: z.string().datetime().nullable().optional(),
});

export const promotionMutationSchema = z.object({
  code: z.string().min(1),
  type: z.string().min(1),
  value: z.number().positive(),
  active: z.boolean().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  maxRedemptions: z.number().int().positive().nullable().optional(),
});

export const packagingMutationSchema = z.object({
  name: z.string().min(1),
  heightCm: z.number().positive(),
  widthCm: z.number().positive(),
  lengthCm: z.number().positive(),
  weightGrams: z.number().nonnegative(),
  active: z.boolean().optional(),
});

export const packagingOverrideBodySchema = z.object({
  productId: z.string().min(1),
  maxUnits: z.number().int().positive(),
});

export const shippingRuleUpdateSchema = z.object({
  price: z.number().nonnegative(),
  estimatedDays: z.number().int().positive().optional(),
  active: z.boolean().optional(),
});

export const storeConfigUpdateSchema = z.object({
  cnpj: z.string().optional(),
  razaoSocial: z.string().optional(),
  inscricaoEstadual: z.string().optional(),
  superFreteFromCep: z.string().optional(),
  superFretePlatformName: z.string().optional(),
  superFreteContactEmail: z.string().email().optional(),
});

export const remotePreviewUnlockSchema = z.object({
  passcode: z.string().min(1),
});

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'error']),
  checks: z.record(z.string(), z.string()).optional(),
});

export const genericOkSchema = z.object({
  ok: z.boolean().optional(),
  data: z.unknown().optional(),
});

export const paginatedResponseSchema = z.object({
  data: z.array(z.record(z.string(), z.unknown())),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
});

export function buildComponentSchemas(): Record<string, Record<string, unknown>> {
  return {
    ErrorResponse: zodToOpenApiSchema(errorResponseSchema),
    GenericOk: zodToOpenApiSchema(genericOkSchema),
    PaginatedResponse: zodToOpenApiSchema(paginatedResponseSchema),
    HealthResponse: zodToOpenApiSchema(healthResponseSchema),
    LoginRequest: zodToOpenApiSchema(loginSchema),
    RegisterRequest: zodToOpenApiSchema(backendRegisterSchema),
    OtpRequest: zodToOpenApiSchema(otpRequestSchema),
    OtpVerifyRequest: zodToOpenApiSchema(otpVerifySchema),
    ResetPasswordRequest: zodToOpenApiSchema(resetPasswordBodySchema),
    AdminRequestOtpRequest: zodToOpenApiSchema(adminRequestOtpBodySchema),
    AdminVerifyOtpRequest: zodToOpenApiSchema(adminVerifyOtpBodySchema),
    CartReservationRequest: zodToOpenApiSchema(cartReservationBodySchema),
    ShippingQuoteRequest: zodToOpenApiSchema(shippingQuoteBodySchema),
    OrderQuoteRequest: zodToOpenApiSchema(orderQuoteBodySchema),
    CreateOrderRequest: zodToOpenApiSchema(createOrderBodySchema),
    ProductCreateRequest: zodToOpenApiSchema(productCreateSchema),
    ProductUpdateRequest: zodToOpenApiSchema(productUpdateSchema),
    CategoryCreateRequest: zodToOpenApiSchema(categoryCreateSchema),
    CategoryUpdateRequest: zodToOpenApiSchema(categoryUpdateSchema),
    ProductMediaCreateRequest: zodToOpenApiSchema(createMediaSchema),
    ProductMediaUpdateRequest: zodToOpenApiSchema(updateMediaSchema),
    BatchMutationRequest: zodToOpenApiSchema(batchMutationSchema),
    PromotionMutationRequest: zodToOpenApiSchema(promotionMutationSchema),
    PackagingMutationRequest: zodToOpenApiSchema(packagingMutationSchema),
    PackagingOverrideRequest: zodToOpenApiSchema(packagingOverrideBodySchema),
    ShippingRuleUpdateRequest: zodToOpenApiSchema(shippingSingleUpdateSchema),
    StoreConfigUpdateRequest: zodToOpenApiSchema(storeConfigUpdateSchema),
    DispatchExternalRequest: zodToOpenApiSchema(dispatchExternalSchema),
    ManualNfePatchRequest: zodToOpenApiSchema(manualNfeUploadSchema),
    RemotePreviewUnlockRequest: zodToOpenApiSchema(remotePreviewUnlockSchema),
  };
}
