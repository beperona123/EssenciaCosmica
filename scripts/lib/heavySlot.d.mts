export const HEAVY_LOCK_NAMESPACE: number;
export function isHeavyCommand(command: string, args: readonly string[]): boolean;
export function heavySlotCount(env?: Record<string, string | undefined>): number;
export function acquireHeavySlot(options: {
  tryLock: (slot: number) => Promise<boolean>;
  slots: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (message: string) => void;
  pollMs?: number;
}): Promise<{ slot: number; waitedMs: number }>;
