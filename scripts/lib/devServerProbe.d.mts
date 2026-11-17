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
export function findForeignDevOrQaLock(
  options?: WaitForForeignDevOptions,
): { server: NextServerProbeEntry; lock?: undefined } | { lock: QaLockSnapshot; server?: undefined } | null;
export function readPgid(pid: number, procRoot?: string): number | null;
export function reapWorktreeStartServers(
  worktreeRoot: string,
  options?: TerminateGroupDeps & { readonly procRoot?: string; readonly ownPgid?: number },
): Promise<Array<{ pid: number; pgid: number; port: number }>>;

export interface SignalSource {
  on(signal: string, handler: () => void): unknown;
  off?(signal: string, handler: () => void): unknown;
  removeListener?(signal: string, handler: () => void): unknown;
}

export interface SignalTarget {
  readonly pid?: number;
  kill(signal: string): unknown;
}

export function installSignalForwarding(
  proc: SignalSource,
  child: SignalTarget,
  options: { readonly detached: boolean; readonly kill?: (pid: number, signal: string) => unknown },
): () => void;

export function isGroupAlive(pgid: number): boolean;

export interface TerminateGroupDeps {
  readonly kill?: (pid: number, signal: string) => unknown;
  readonly isGroupAlive?: (pgid: number) => boolean;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly graceMs?: number;
  readonly pollMs?: number;
  readonly ownPgid?: number;
}

export function terminateGroup(pgid: number, deps?: TerminateGroupDeps): Promise<void>;
