export type WatchdogThresholds = {
  readonly anonShare: number;
  readonly psiFull10: number;
  readonly strikes: number;
  readonly quietResetMs: number;
  readonly escalateAfterMs: number;
};
export type CgroupSample = { readonly maxBytes: number | null; readonly anonBytes: number; readonly psiFull10: number };
export type WatchdogState = {
  readonly strikes: number; readonly level: number; readonly lastStrikeAt: number | null;
  readonly lastActionAt: number | null;
};
export const DEFAULT_THRESHOLDS: WatchdogThresholds;
export function parseCgroup(files: { max: string; stat: string; pressure: string }): CgroupSample;
export function readCgroupMemory(root?: string, options?: { strict?: boolean }): CgroupSample & { readonly swapBytes: number };
export function initialState(): WatchdogState;
export function nextState(
  state: WatchdogState,
  sample: CgroupSample,
  nowMs: number,
  thresholds?: WatchdogThresholds,
): { state: WatchdogState; action: number | null };
export function classifyProcess(argv: readonly string[]): 'protected' | 'test' | 'other';
export function pickTestGroups(
  procs: ReadonlyArray<{ pid: number; pgid: number; argv: readonly string[] }>,
  options?: { excludePgids?: readonly number[] },
): number[];
