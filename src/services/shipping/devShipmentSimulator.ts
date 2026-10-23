import crypto from 'crypto';
import { InfrastructureError } from '@/lib/errors';
import { publicAppUrl } from '@/lib/env';
import { logError } from '@/lib/log';

export interface SuperFreteWebhookData {
  id: string;
  status?: string | null;
  tracking?: string | null;
  tracking_url?: string | null;
  tags?: Array<{ tag: string }>;
  created_at?: string | null;
  paid_at?: string | null;
  generated_at?: string | null;
  posted_at?: string | null;
  delivered_at?: string | null;
  canceled_at?: string | null;
  expired_at?: string | null;
  [key: string]: unknown;
}

export interface SuperFreteWebhookPayload {
  name: string;
  data: SuperFreteWebhookData;
}

export interface BuildSuperFreteWebhookEventInput {
  name: string;
  superfreteOrderId?: string;
  id?: string;
  status?: string | null;
  tracking?: string | null;
  tracking_url?: string | null;
  trackingUrl?: string | null;
  tags?: Array<{ tag: string }> | string[];
  timestamp?: string | Date | null;
  data?: Record<string, unknown>;
}

/**
 * Builds a valid SuperFrete webhook payload shape `{ name, data }` matching
 * the carrier webhook schema and timestamp conventions.
 */
export function buildSuperFreteWebhookEvent(
  inputOrName: BuildSuperFreteWebhookEventInput | string,
  extra?: Partial<BuildSuperFreteWebhookEventInput> | string,
): SuperFreteWebhookPayload {
  let input: BuildSuperFreteWebhookEventInput;
  if (typeof inputOrName === 'string') {
    if (typeof extra === 'string') {
      input = { name: inputOrName, superfreteOrderId: extra };
    } else {
      input = { name: inputOrName, ...(extra ?? {}) };
    }
  } else {
    input = inputOrName;
  }

  const name = input.name;
  const superfreteOrderId = input.superfreteOrderId ?? input.id ?? '';
  const status = input.status ?? name.replace(/^order\./, '');
  const ts = (input.timestamp instanceof Date ? input.timestamp.toISOString() : input.timestamp) ?? new Date().toISOString();

  const tags: Array<{ tag: string }> | undefined = input.tags
    ? input.tags.map((t) => (typeof t === 'string' ? { tag: t } : t))
    : undefined;

  const tracking = input.tracking ?? null;
  const trackingUrl =
    input.trackingUrl ?? input.tracking_url ?? (tracking ? `https://superfrete.com/rastreio/${tracking}` : null);

  const eventKey = name.replace(/^order\./, '').toLowerCase();

  const data: SuperFreteWebhookData = {
    id: superfreteOrderId,
    status,
    tracking,
    tracking_url: trackingUrl,
    tags,
    created_at: ts,
    paid_at: eventKey === 'released' ? ts : undefined,
    generated_at: eventKey === 'generated' ? ts : undefined,
    posted_at: eventKey === 'posted' ? ts : undefined,
    delivered_at: eventKey === 'delivered' ? ts : undefined,
    canceled_at: eventKey === 'canceled' || eventKey === 'cancelled' ? ts : undefined,
    expired_at: eventKey === 'expired' ? ts : undefined,
    ...(input.data ?? {}),
  };

  return { name, data };
}

/**
 * Signs a SuperFrete webhook payload or raw string body with HMAC-SHA256,
 * matching `X-ME-Signature` header verification.
 */
export function signSuperFreteWebhookBody(
  body: string | object,
  secret?: string,
): string {
  const resolvedSecret = secret ?? process.env.SUPERFRETE_WEBHOOK_SECRET;
  if (!resolvedSecret) {
    throw new InfrastructureError('Webhook da SuperFrete não configurado.');
  }
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return crypto.createHmac('sha256', resolvedSecret).update(raw).digest('hex');
}

export const DEV_SIMULATION_STEPS = [
  'order.released',
  'order.generated',
  'order.posted',
  'order.delivered',
] as const;

export type WebhookDispatcher = (
  payload: SuperFreteWebhookPayload,
  signature: string,
) => Promise<unknown>;

export interface ScheduleDevShipmentSimulationOptions {
  shipmentId: string;
  superfreteOrderId?: string | null;
  orderId?: string | null;
  trackingCode?: string | null;
  trackingUrl?: string | null;
  stepMs?: number;
  dispatcher?: WebhookDispatcher;
  secret?: string;
}

export interface DevShipmentSimulationHandle {
  shipmentId: string;
  cancel: () => void;
  promise: Promise<void>;
}

interface ActiveSimulation {
  shipmentId: string;
  timer: NodeJS.Timeout | null;
  cancelled: boolean;
  cancel: () => void;
}

const activeSimulations = new Map<string, ActiveSimulation>();

let customDevWebhookDispatcher: WebhookDispatcher | null = null;

export function setDevWebhookDispatcher(dispatcher: WebhookDispatcher | null): void {
  customDevWebhookDispatcher = dispatcher;
}

export function getDevWebhookDispatcher(): WebhookDispatcher | null {
  return customDevWebhookDispatcher;
}

export function cancelDevShipmentSimulation(shipmentId: string): boolean {
  const active = activeSimulations.get(shipmentId);
  if (active) {
    active.cancel();
    return true;
  }
  return false;
}

async function defaultWebhookDispatcher(
  payload: SuperFreteWebhookPayload,
  signature: string,
): Promise<unknown> {
  if (customDevWebhookDispatcher) {
    return await customDevWebhookDispatcher(payload, signature);
  }
  const url = `${publicAppUrl()}/api/webhooks/superfrete`;
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-me-signature': signature,
      },
      body,
    });
    return res;
  } catch (err) {
    logError('devShipmentSimulator', `Failed to POST simulated webhook to ${url}`, err);
    return null;
  }
}

/**
 * Schedules an in-memory progression of SuperFrete carrier tracking webhooks
 * for a shipment in dev mode. Uses unref timers so they do not keep node alive.
 */
export function scheduleDevShipmentSimulation(
  options: ScheduleDevShipmentSimulationOptions,
): DevShipmentSimulationHandle {
  const {
    shipmentId,
    superfreteOrderId = '',
    orderId = null,
    trackingCode = null,
    trackingUrl = null,
    stepMs = 3000,
    dispatcher = defaultWebhookDispatcher,
    secret,
  } = options;

  // Cancel any existing active simulation for this shipment
  const existing = activeSimulations.get(shipmentId);
  if (existing) {
    existing.cancel();
  }

  let resolvePromise!: () => void;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });

  const state: ActiveSimulation = {
    shipmentId,
    timer: null,
    cancelled: false,
    cancel: () => {
      state.cancelled = true;
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      activeSimulations.delete(shipmentId);
      resolvePromise();
    },
  };

  activeSimulations.set(shipmentId, state);

  let currentStepIndex = 0;

  const runNextStep = async () => {
    if (state.cancelled) return;
    if (currentStepIndex >= DEV_SIMULATION_STEPS.length) {
      activeSimulations.delete(shipmentId);
      resolvePromise();
      return;
    }

    const stepName = DEV_SIMULATION_STEPS[currentStepIndex]!;
    currentStepIndex++;

    const event = buildSuperFreteWebhookEvent({
      name: stepName,
      superfreteOrderId: superfreteOrderId ?? undefined,
      tracking: trackingCode,
      trackingUrl,
      tags: orderId ? [{ tag: orderId }] : undefined,
    });

    try {
      const signature = signSuperFreteWebhookBody(event, secret);
      await dispatcher(event, signature);
    } catch (err) {
      logError('devShipmentSimulator', `Error dispatching simulated step ${stepName}`, err);
    }

    if (state.cancelled) return;

    if (currentStepIndex < DEV_SIMULATION_STEPS.length) {
      scheduleTimer();
    } else {
      activeSimulations.delete(shipmentId);
      resolvePromise();
    }
  };

  const scheduleTimer = () => {
    if (state.cancelled) return;
    const timer = setTimeout(() => {
      void runNextStep();
    }, stepMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    state.timer = timer;
  };

  scheduleTimer();

  return {
    shipmentId,
    cancel: state.cancel,
    promise,
  };
}
