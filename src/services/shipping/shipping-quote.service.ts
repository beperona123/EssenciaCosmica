import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ValidationError } from '@/lib/errors';
import { get as getStoreConfig, assertConfigured } from '@/services/config/store-config.service';
import { CORREIOS_BOUNDS } from './correiosBounds';
import { flattenItems, solve, toCorreiosBounds } from './packing.service';
import type { Box, CartLine, PackConfig, PackOverride, Package } from './packing.service';
import { getActivePackagingOptions } from './packaging-catalog.service';
import { SuperFreteService, type SuperFreteQuoteOption } from './superfrete.service';
import { logError } from '@/lib/log';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Converte para objeto/array simples compatível com colunas JsonValue sem importar tipos internos do ORM
function toJson(value: unknown) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

export interface ShippingQuoteCartLine {
  productId: string;
  quantity: number;
}

export interface QuoteForCartInput {
  toCep: string;
  toState: string;
  lines: readonly ShippingQuoteCartLine[];
  // Valor declarado/seguro enviado à transportadora (subtotal dos itens já com desconto)
  declaredValue: number;
}

export type ShippingFallbackReason = 'NO_FIT' | 'EXCEEDS_MAX_BOXES' | 'CARRIER_ERROR' | 'NO_RULE';

export interface ShippingQuoteOption {
  serviceId: number;
  name: string;
  carrier: string | null;
  price: number;
  deliveryDays: number | null;
  deliveryRangeMin: number | null;
  deliveryRangeMax: number | null;
  estimated: boolean;
}

export interface QuoteForCartResult {
  options: ShippingQuoteOption[];
  estimated: boolean;
  reason?: ShippingFallbackReason;
  fromCep: string;
  toCep: string;
  insuranceValue: number;
  packages: Package[];
  rawResponseJson: unknown | null;
}

// Aceita db ou tx para lockForOrder rodar dentro da transação de OrderService.createOrder
type DbClient = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

async function flatFallback(
  toState: string,
  reason: ShippingFallbackReason,
  fromCep: string,
  toCep: string,
  insuranceValue: number,
): Promise<QuoteForCartResult> {
  const rule = await db.orm.public.ShippingRule.where({ state: toState }).first();
  const price = rule && rule.isActive ? Number(rule.price) : 0;
  const finalReason: ShippingFallbackReason = price > 0 ? reason : 'NO_RULE';

  return {
    options: [
      {
        serviceId: 0,
        name: 'Entrega padrão',
        carrier: null,
        price,
        deliveryDays: null,
        deliveryRangeMin: null,
        deliveryRangeMax: null,
        estimated: true,
      },
    ],
    estimated: true,
    reason: finalReason,
    fromCep,
    toCep,
    insuranceValue,
    packages: [],
    rawResponseJson: null,
  };
}

// Soma preços entre volumes, usa o maior prazo e mantém apenas serviços disponíveis para todos os volumes
function mergePackageOptions(perPackage: readonly SuperFreteQuoteOption[][]): SuperFreteQuoteOption[] {
  if (perPackage.length === 0) return [];
  const [first, ...rest] = perPackage;
  const merged: SuperFreteQuoteOption[] = [];

  for (const option of first) {
    let price = option.price;
    let deliveryDays = option.deliveryDays;
    let deliveryRangeMin = option.deliveryRangeMin;
    let deliveryRangeMax = option.deliveryRangeMax;
    let availableInEveryPackage = true;

    for (const packageOptions of rest) {
      const match = packageOptions.find((o) => o.serviceId === option.serviceId);
      if (!match) {
        availableInEveryPackage = false;
        break;
      }
      price += match.price;
      deliveryDays = deliveryDays == null || match.deliveryDays == null ? null : Math.max(deliveryDays, match.deliveryDays);
      deliveryRangeMin =
        deliveryRangeMin == null || match.deliveryRangeMin == null ? null : Math.max(deliveryRangeMin, match.deliveryRangeMin);
      deliveryRangeMax =
        deliveryRangeMax == null || match.deliveryRangeMax == null ? null : Math.max(deliveryRangeMax, match.deliveryRangeMax);
    }

    if (availableInEveryPackage) {
      merged.push({ ...option, price: round2(price), deliveryDays, deliveryRangeMin, deliveryRangeMax });
    }
  }

  return merged;
}

export class ShippingQuoteService {
  // Nunca lança em falha de empacotamento ou transportadora: aplica tabela fixa por UF (estimated) para não travar o checkout
  static async quoteForCart(input: QuoteForCartInput): Promise<QuoteForCartResult> {
    if (input.lines.length === 0) {
      throw new ValidationError('O carrinho está vazio.');
    }

    const config = await getStoreConfig();
    const fromCep = config.superFreteFromCep;

    const productIds = [...new Set(input.lines.map((l) => l.productId))];
    const products = await db.orm.public.Product.where((p) => p.id.in(productIds)).all();
    const productById = new Map(products.map((p) => [p.id, p]));

    const hasMissingDims = input.lines.some((line) => {
      const product = productById.get(line.productId);
      return (
        !product ||
        product.weightGrams == null ||
        product.heightMm == null ||
        product.widthMm == null ||
        product.lengthMm == null
      );
    });
    if (hasMissingDims) {
      return flatFallback(input.toState, 'NO_FIT', fromCep, input.toCep, input.declaredValue);
    }

    const cartLines: CartLine[] = input.lines.map((line) => {
      const product = productById.get(line.productId)!;
      return {
        productId: line.productId,
        quantity: line.quantity,
        heightMm: product.heightMm!,
        widthMm: product.widthMm!,
        lengthMm: product.lengthMm!,
        weightGrams: product.weightGrams!,
      };
    });
    const items = flattenItems(cartLines);

    const activeBoxes = await getActivePackagingOptions();
    const activeBoxIds = new Set(activeBoxes.map((b) => b.id));
    const allOverrides = await db.orm.public.PackagingOptionProduct.all();
    const overrides: PackOverride[] = allOverrides
      .filter((o) => activeBoxIds.has(o.packagingOptionId))
      .map((o) => ({
        packagingOptionId: o.packagingOptionId,
        productId: o.productId,
        fits: o.fits,
        maxQuantity: o.maxQuantity,
      }));

    const boxes: Box[] = activeBoxes.map((b) => ({
      id: b.id,
      innerDimsMmDesc: [b.innerHeightMm, b.innerWidthMm, b.innerLengthMm].sort((a, c) => c - a) as [number, number, number],
      innerVolumeMm3: b.innerHeightMm * b.innerWidthMm * b.innerLengthMm,
      maxWeightGrams: b.maxWeightGrams,
      emptyWeightGrams: b.emptyWeightGrams,
    }));

    const packConfig: PackConfig = {
      fillFactor: Number(config.packingFillFactor),
      maxBoxes: config.packingMaxBoxes,
      correios: CORREIOS_BOUNDS,
    };

    const packResult = solve(items, boxes, overrides, packConfig);
    if (!packResult.ok) {
      return flatFallback(input.toState, packResult.reason, fromCep, input.toCep, input.declaredValue);
    }

    const serviceIds = config.defaultServiceIds
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (serviceIds.length === 0) {
      return flatFallback(input.toState, 'CARRIER_ERROR', fromCep, input.toCep, input.declaredValue);
    }

    let perPackageOptions: SuperFreteQuoteOption[][];
    try {
      perPackageOptions = await Promise.all(
        packResult.packages.map((pkg) => {
          const bounds = toCorreiosBounds(
            [pkg.lengthMm, pkg.widthMm, pkg.heightMm],
            pkg.weightGrams,
          );
          return SuperFreteService.calculate({
            fromCep,
            toCep: input.toCep,
            serviceIds,
            package: {
              heightCm: bounds.heightCm,
              widthCm: bounds.widthCm,
              lengthCm: bounds.lengthCm,
              weightKg: bounds.weightKg,
            },
            insuranceValue: input.declaredValue,
          });
        }),
      );
    } catch (err) {
      // Loga a causa mesmo aplicando fallback para erros de entrada não passarem despercebidos
      logError('shipping-quote', 'SuperFrete quote failed; falling back (CARRIER_ERROR)', err);
      return flatFallback(input.toState, 'CARRIER_ERROR', fromCep, input.toCep, input.declaredValue);
    }

    const merged = mergePackageOptions(perPackageOptions);
    if (merged.length === 0) {
      return flatFallback(input.toState, 'CARRIER_ERROR', fromCep, input.toCep, input.declaredValue);
    }

    return {
      options: merged.map((o) => ({ ...o, estimated: false })),
      estimated: false,
      fromCep,
      toCep: input.toCep,
      insuranceValue: input.declaredValue,
      packages: packResult.packages,
      rawResponseJson: perPackageOptions,
    };
  }

  // Persiste a opção escolhida como snapshot imutável dentro da transação de criação do pedido
  static async lockForOrder(
    orderId: string,
    serviceId: number,
    quote: QuoteForCartResult,
    client: DbClient = db,
  ) {
    const chosen = quote.options.find((o) => o.serviceId === serviceId);
    if (!chosen) {
      throw new ValidationError('Opção de frete inválida.');
    }

    const packageCount = quote.packages.length;
    const packedWeightGrams = quote.packages.reduce((sum, p) => sum + p.weightGrams, 0);
    const packedHeightMm = quote.packages.reduce((max, p) => Math.max(max, p.heightMm), 0);
    const packedWidthMm = quote.packages.reduce((max, p) => Math.max(max, p.widthMm), 0);
    const packedLengthMm = quote.packages.reduce((max, p) => Math.max(max, p.lengthMm), 0);

    return client.orm.public.ShippingQuote.create({
      id: crypto.randomUUID(),
      orderId,
      provider: 'superfrete',
      source: quote.estimated ? 'FLAT_RULE_FALLBACK' : 'SUPERFRETE_LIVE',
      fromCep: quote.fromCep,
      toCep: quote.toCep,
      serviceId: chosen.serviceId,
      serviceName: chosen.name,
      carrier: chosen.carrier,
      price: chosen.price.toFixed(2),
      insuranceValue: quote.insuranceValue.toFixed(2),
      deliveryDays: chosen.deliveryDays,
      deliveryRangeMin: chosen.deliveryRangeMin,
      deliveryRangeMax: chosen.deliveryRangeMax,
      packedWeightGrams,
      packedHeightMm,
      packedWidthMm,
      packedLengthMm,
      packageCount,
      packagesJson: toJson(quote.packages.length > 0 ? quote.packages : null),
      isEstimated: quote.estimated,
      rawResponseJson: toJson(quote.rawResponseJson),
      lockedAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
  }

  // Recota e atualiza ShippingQuote e Order.freightEstimated no local quando a cotação travada expirou ou estava estimada
  static async relock(orderId: string): Promise<void> {
    const order = await db.orm.public.Order
      .where({ id: orderId })
      .include('orderItems')
      .include('shippingAddress')
      .include('shippingQuote')
      .first();
    if (!order) return;

    const quote = order.shippingQuote as Record<string, unknown> | null | undefined;
    if (!quote) return;

    const isFresh = quote.expiresAt ? new Date(quote.expiresAt as string).getTime() > Date.now() : false;
    if (isFresh && !quote.isEstimated) return;

    const address = order.shippingAddress as Record<string, unknown> | null | undefined;
    const orderItems = (order.orderItems ?? []) as Array<Record<string, unknown>>;
    if (!address || orderItems.length === 0) return;

    await assertConfigured();

    const requoted = await this.quoteForCart({
      toCep: address.cep as string,
      toState: address.state as string,
      lines: orderItems.map((item) => ({ productId: item.productId as string, quantity: item.quantity as number })),
      declaredValue: Number(quote.insuranceValue),
    });

    const chosen = requoted.options.find((o) => o.serviceId === quote.serviceId) ?? requoted.options[0];

    await db.orm.public.ShippingQuote.where({ id: quote.id as string }).update({
      price: chosen.price.toFixed(2),
      isEstimated: requoted.estimated,
      lockedAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    await db.orm.public.Order.where({ id: orderId }).update({
      freightEstimated: requoted.estimated,
      updatedAt: new Date(),
    });
  }
}
