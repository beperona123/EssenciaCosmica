export const HEAVY_LOCK_NAMESPACE: number;
export function adminDatabaseUrl(options?: { cwd?: string; env?: Record<string, string | undefined> }): string | null;
export type SuiteClass = 'unit' | 'integration' | 'e2e';
export type CgroupMemory = { readonly maxBytes: number | null; readonly anonBytes: number; readonly swapBytes?: number };
export const SAFETY_BYTES: number;
export function suiteClass(command: string, args: readonly string[]): SuiteClass | null;
export function isHeavyCommand(command: string, args: readonly string[]): boolean;
export function memoryNeedBytes(cls: SuiteClass, env?: Record<string, string | undefined>): number;
export function headroomVerdict(memory: CgroupMemory, needBytes: number): { ok: boolean; reason: string };
export function waitForHeadroom(options: {
  read: () => CgroupMemory;
  needBytes: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (message: string) => void;
  pollMs?: number;
  maxWaitMs?: number;
}): Promise<{ ok: boolean; waitedMs: number; reason?: string }>;
export const MAX_HEAVY_SLOTS: number;
export function heavySlotCount(env?: Record<string, string | undefined>): number;
export function acquireHeavySlotClear(options: {
  acquire: () => Promise<number>;
  release: (slot: number) => Promise<void>;
  blocked: () => Promise<boolean>;
  waitClear: () => Promise<void>;
}): Promise<number>;
export function acquireHeavySlot(options: {
  tryLock: (slot: number) => Promise<boolean>;
  slots: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (message: string) => void;
  pollMs?: number;
}): Promise<{ slot: number; waitedMs: number }>;
