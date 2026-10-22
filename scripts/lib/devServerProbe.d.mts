export interface NextServerProbeEntry {
  readonly pid: number;
  readonly childPid?: number;
  readonly kind: 'dev' | 'start';
  readonly cwd: string;
  readonly port: number;
}

export interface ProbeOptions {
  readonly procRoot?: string;
}

export interface QaLockSnapshot {
  readonly pid: number;
  readonly worktree?: string;
  readonly port?: number;
  readonly pgid?: number;
  readonly acquiredAt?: string;
}

export interface WaitForForeignDevOptions {
  readonly currentCwd?: string;
  readonly probeFn?: () => readonly NextServerProbeEntry[];
  readonly readQaLockFn?: () => QaLockSnapshot | null;
  readonly isPidAliveFn?: (pid: number) => boolean;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly nowFn?: () => number;
  readonly logFn?: (msg: string) => void;
  readonly pollMs?: number;
  readonly waitLogEveryMs?: number;
}

export function probeNextServers(options?: ProbeOptions): NextServerProbeEntry[];
export function findLiveNextDevServers(options?: ProbeOptions): NextServerProbeEntry[];
export function formatDevServerRefusal(
  servers: ReadonlyArray<Pick<NextServerProbeEntry, 'pid' | 'childPid' | 'cwd' | 'port'> & { readonly kind?: 'dev' | 'start' }>,
  callerLabel?: string,
): string;
export function readQaLock(lockPath?: string): QaLockSnapshot | null;
export function isPidAlive(pid: number): boolean;
export function waitForForeignDevOrQaLock(options?: WaitForForeignDevOptions): Promise<void>;
