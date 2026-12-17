#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Parse port from command-line arguments or environment variables.
 * @param {readonly string[]} argv
 * @param {Record<string, string>} envMap
 * @returns {number}
 */
function parsePort(argv, envMap) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if ((arg === '-p' || arg === '--port') && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
    if (arg.startsWith('--port=')) {
      const parsed = Number.parseInt(arg.slice('--port='.length), 10);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
  }
  if (envMap.PORT) {
    const parsed = Number.parseInt(envMap.PORT, 10);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return 3000;
}

/**
 * Determine whether an argv array is an actual `next dev` or `next start` invocation.
 * Rejects shells (`bash -c "..."`), `grep`, `pgrep`, etc.
 * @param {readonly string[]} argv
 * @returns {'dev' | 'start' | 'next-server' | null}
 */
function classifyArgv(argv) {
  if (argv.length === 0) return null;
  const exe = path.basename(argv[0] ?? '');

  if (exe.startsWith('next-server')) {
    return 'next-server';
  }

  // Never match shells or search tools whose script strings mention "next dev"
  const ignoredExecutables = new Set([
    'sh',
    'bash',
    'dash',
    'zsh',
    'grep',
    'pgrep',
    'pkill',
    'rg',
    'find',
    'ps',
    'sleep',
  ]);
  if (ignoredExecutables.has(exe)) {
    return null;
  }

  const isNodeOrNext =
    exe === 'node' ||
    exe === 'nodejs' ||
    exe === 'next' ||
    (argv[0]?.endsWith('/next') ?? false);
  if (!isNodeOrNext) {
    return null;
  }

  // Find the `next` script argument if `exe` is `node`
  let subcommandIndex = -1;
  if (exe === 'next') {
    subcommandIndex = 1;
  } else {
    for (let i = 1; i < argv.length; i++) {
      const arg = argv[i] ?? '';
      if (arg === '-e' || arg === '--eval' || arg === '-p' || arg === '--print') {
        return null;
      }
      const base = path.basename(arg);
      if (
        base === 'next' ||
        arg.endsWith('/node_modules/.bin/next') ||
        arg.includes('/next/dist/bin/next')
      ) {
        subcommandIndex = i + 1;
        break;
      }
    }
  }

  if (subcommandIndex === -1 || subcommandIndex >= argv.length) {
    return null;
  }

  const sub = argv[subcommandIndex];
  if (sub === 'dev') return 'dev';
  if (sub === 'start') return 'start';
  return null;
}

/**
 * Scan `/proc` for live Next.js `dev` and `start` servers.
 * @param {{ procRoot?: string }} [options]
 */
export function probeNextServers(options = {}) {
  const procRoot = options.procRoot ?? '/proc';
  if (!fs.existsSync(procRoot)) {
    return [];
  }

  let entries = [];
  try {
    entries = fs.readdirSync(procRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  /** @type {Map<number, { pid: number; ppid: number; kind: 'dev' | 'start' | 'next-server'; cwd: string; port: number; argv: string[] }>} */
  const rawProcesses = new Map();

  for (const entry of entries) {
    if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue;
    const pid = Number.parseInt(entry.name, 10);
    const pidDir = path.join(procRoot, entry.name);

    try {
      const cmdlineRaw = fs.readFileSync(path.join(pidDir, 'cmdline'), 'utf8');
      const argv = cmdlineRaw.split('\0').filter(Boolean);
      const kind = classifyArgv(argv);
      if (!kind) continue;

      let ppid = 1;
      try {
        const statusRaw = fs.readFileSync(path.join(pidDir, 'status'), 'utf8');
        const ppidMatch = statusRaw.match(/^PPid:\s*(\d+)/m);
        if (ppidMatch?.[1]) {
          ppid = Number.parseInt(ppidMatch[1], 10);
        }
      } catch {
        // optional status
      }

      /** @type {Record<string, string>} */
      const envMap = {};
      try {
        const envRaw = fs.readFileSync(path.join(pidDir, 'environ'), 'utf8');
        for (const item of envRaw.split('\0')) {
          const eqIdx = item.indexOf('=');
          if (eqIdx > 0) {
            envMap[item.slice(0, eqIdx)] = item.slice(eqIdx + 1);
          }
        }
      } catch {
        // optional environ
      }

      let cwd = 'unknown';
      try {
        cwd = fs.readlinkSync(path.join(pidDir, 'cwd'));
      } catch {
        // process may have vanished or permission denied
      }

      const port = parsePort(argv, envMap);
      rawProcesses.set(pid, { pid, ppid, kind, cwd, port, argv, envMap });
    } catch {
      // PID vanished mid-scan; skip safely
      continue;
    }
  }

  /** @type {Array<{ pid: number; childPid?: number; kind: 'dev' | 'start'; cwd: string; port: number }>} */
  const results = [];
  const attachedChildren = new Set();

  for (const proc of rawProcesses.values()) {
    if (proc.kind === 'dev' || proc.kind === 'start') {
      let childPid;
      for (const candidate of rawProcesses.values()) {
        if (candidate.kind === 'next-server' && candidate.ppid === proc.pid) {
          childPid = candidate.pid;
          attachedChildren.add(candidate.pid);
          break;
        }
      }
      results.push({
        pid: proc.pid,
        ...(childPid !== undefined ? { childPid } : {}),
        kind: proc.kind,
        cwd: proc.cwd,
        port: proc.port,
      });
    }
  }

  // Any unattached next-server whose parent isn't a known `next start` is treated as a live dev server
  for (const proc of rawProcesses.values()) {
    if (proc.kind === 'next-server' && !attachedChildren.has(proc.pid)) {
      const parent = rawProcesses.get(proc.ppid);
      if (parent?.kind === 'start') continue;

      // Check environment variables of next-server (e.g. npm start / playwright webServer)
      const env = proc.envMap ?? {};
      const isStartEnv =
        env.npm_lifecycle_script === 'next start' ||
        env.npm_command === 'start' ||
        env.NEXT_DIST_DIR === '.next-e2e' ||
        env.NEXT_PUBLIC_E2E_TEST === 'true';
      if (isStartEnv) {
        results.push({
          pid: proc.pid,
          kind: 'start',
          cwd: proc.cwd,
          port: proc.port,
        });
        continue;
      }

      // Check parent / ancestor cmdline for `next start` or `npm start` (e.g. shell wrappers)
      let isAncestorStart = false;
      let currPpid = proc.ppid;
      for (let i = 0; i < 3 && currPpid > 1; i++) {
        try {
          const parentCmdline = fs.readFileSync(path.join(procRoot, String(currPpid), 'cmdline'), 'utf8');
          if (
            parentCmdline.includes('next start') ||
            parentCmdline.includes('npm\0start') ||
            parentCmdline.includes('npm start')
          ) {
            isAncestorStart = true;
            break;
          }
          const parentStatus = fs.readFileSync(path.join(procRoot, String(currPpid), 'status'), 'utf8');
          const ppidMatch = parentStatus.match(/^PPid:\s*(\d+)/m);
          currPpid = ppidMatch?.[1] ? Number.parseInt(ppidMatch[1], 10) : 1;
        } catch {
          break;
        }
      }
      if (isAncestorStart) {
        results.push({
          pid: proc.pid,
          kind: 'start',
          cwd: proc.cwd,
          port: proc.port,
        });
        continue;
      }

      results.push({
        pid: proc.pid,
        kind: 'dev',
        cwd: proc.cwd,
        port: proc.port,
      });
    }
  }

  return results;
}

/**
 * Return only live `next dev` servers.
 * @param {{ procRoot?: string }} [options]
 */
export function findLiveNextDevServers(options = {}) {
  return probeNextServers(options).filter((s) => s.kind === 'dev');
}

/*
 * Process-group signalling for the test gates (openspec fix-gate-orphan-webserver).
 *
 * Playwright runs its `webServer` (`next start`) in a detached process group and tears it down
 * only on SIGINT. A SIGTERM kills Playwright on the spot, and a second SIGINT is a forced quit;
 * both skip the teardown and leave the server running with its port and 0.5-1 GB (verified
 * against @playwright/test, docs/setup.md 2026-11-15). So the wrapped runner gets its own group,
 * any stop request reaches it once as SIGINT, and only a repeated request escalates to SIGKILL.
 */

const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * Forwards SIGINT/SIGTERM/SIGHUP received by `proc` to `child`: the first one as SIGINT (the
 * graceful stop of Playwright and Jest), any later one as SIGKILL (someone insists; a second
 * graceful signal would only skip the teardown).
 * With `detached` the target is the child's whole group (`-pid`); otherwise the child itself.
 * Returns a function that removes the listeners.
 * @param {{ on: Function; off?: Function; removeListener?: Function }} proc
 * @param {{ pid?: number; kill: (signal: string) => unknown }} child
 * @param {{ detached: boolean; kill?: (pid: number, signal: string) => unknown }} options
 */
export function installSignalForwarding(proc, child, { detached, kill = (pid, signal) => process.kill(pid, signal) }) {
  let forwarded = false;
  const send = (signal) => {
    try {
      if (detached && child.pid) kill(-child.pid, signal);
      else child.kill(signal);
    } catch {
      // already gone
    }
  };
  const handlers = FORWARDED_SIGNALS.map((signal) => {
    const handler = () => {
      send(forwarded ? 'SIGKILL' : 'SIGINT');
      forwarded = true;
    };
    proc.on(signal, handler);
    return [signal, handler];
  });
  return () => {
    for (const [signal, handler] of handlers) (proc.off ?? proc.removeListener).call(proc, signal, handler);
  };
}

/** True while any process of group `pgid` exists. */
export function isGroupAlive(pgid) {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * SIGTERM to group `pgid`, then SIGKILL if it is still alive after `graceMs`.
 * Never touches PGID 0/1 or our own group.
 * @param {number} pgid
 * @param {{
 *   kill?: (pid: number, signal: string) => unknown;
 *   isGroupAlive?: (pgid: number) => boolean;
 *   sleep?: (ms: number) => Promise<void>;
 *   graceMs?: number;
 *   pollMs?: number;
 *   ownPgid?: number;
 * }} [deps]
 */
export async function terminateGroup(pgid, deps = {}) {
  const kill = deps.kill ?? ((pid, signal) => process.kill(pid, signal));
  const alive = deps.isGroupAlive ?? isGroupAlive;
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const graceMs = deps.graceMs ?? 5_000;
  const pollMs = deps.pollMs ?? 100;
  if (!Number.isInteger(pgid) || pgid <= 1 || pgid === deps.ownPgid) return;
  try {
    kill(-pgid, 'SIGTERM');
  } catch {
    return;
  }
  for (let waited = 0; waited < graceMs; waited += pollMs) {
    if (!alive(pgid)) return;
    await sleep(pollMs);
  }
  if (!alive(pgid)) return;
  try {
    kill(-pgid, 'SIGKILL');
  } catch {
    // gone in between
  }
}

/**
 * Process group of `pid`, from `/proc/<pid>/stat` (the field after state and ppid). The `comm`
 * field can hold spaces and parentheses, so parse from its last `)`.
 * @param {number} pid
 * @param {string} [procRoot]
 * @returns {number | null}
 */
export function readPgid(pid, procRoot = '/proc') {
  try {
    const stat = fs.readFileSync(path.join(procRoot, String(pid), 'stat'), 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const pgid = Number.parseInt(fields[2] ?? '', 10);
    return Number.isInteger(pgid) ? pgid : null;
  } catch {
    return null;
  }
}

/**
 * Safety net for Playwright `webServer`s left behind by a killed test run (openspec
 * fix-gate-orphan-webserver): stops every `next start` whose cwd is `worktreeRoot`, by its
 * process group (SIGTERM, then SIGKILL after the grace period). Never touches `next dev`, other
 * worktrees, PGID 0/1 or our own group. Returns what it stopped.
 * @param {string} worktreeRoot
 * @param {{ procRoot?: string; ownPgid?: number; kill?: (pid: number, signal: string) => unknown; isGroupAlive?: (pgid: number) => boolean; sleep?: (ms: number) => Promise<void>; graceMs?: number; pollMs?: number }} [options]
 * @returns {Promise<Array<{ pid: number; pgid: number; port: number }>>}
 */
export async function reapWorktreeStartServers(worktreeRoot, options = {}) {
  const procRoot = options.procRoot ?? '/proc';
  const root = path.resolve(worktreeRoot);
  const ownPgid = options.ownPgid ?? readPgid(process.pid) ?? undefined;
  const reaped = [];
  const seen = new Set();
  for (const server of probeNextServers({ procRoot })) {
    if (server.kind !== 'start' || path.resolve(server.cwd) !== root) continue;
    const pgid = readPgid(server.pid, procRoot);
    if (pgid === null || pgid <= 1 || pgid === ownPgid || seen.has(pgid)) continue;
    seen.add(pgid);
    await terminateGroup(pgid, { ...options, ownPgid });
    reaped.push({ pid: server.pid, pgid, port: server.port });
  }
  return reaped;
}

/**
 * Format a clear refusal message naming each live `next dev` server's worktree, PID, and port.
 * @param {ReadonlyArray<{ pid: number; childPid?: number; cwd: string; port: number }>} servers
 * @param {string} [callerLabel]
 */
export function formatDevServerRefusal(servers, callerLabel = 'npm run pr:gate') {
  const details = servers
    .map(
      (s) =>
        `  • worktree: ${s.cwd} | PID ${s.pid}${s.childPid ? ` (child ${s.childPid})` : ''} | port ${s.port}`,
    )
    .join('\n');
  return `✖ Live 'next dev' server(s) detected before running '${callerLabel}':\n${details}\nStop 'next dev' (or wait for the other worktree's QA session to finish) and retry (CLAUDE.md).`;
}

/**
 * Read the QA lock file (`~/.orq/qa.lock`) if present.
 * @param {string} [lockPath]
 */
export function readQaLock(
  lockPath = process.env.ORQ_QA_LOCK_PATH || path.join(os.homedir(), '.orq', 'qa.lock'),
) {
  if (!fs.existsSync(lockPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Default check whether a PID is alive.
 * @param {number} pid
 */
export function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Wait while a foreign worktree's `next dev` or foreign QA lock is active;
 * refuse immediately if a `next dev` is running in the same worktree.
 * @param {{
 *   currentCwd?: string;
 *   probeFn?: () => Array<{ pid: number; childPid?: number; kind: 'dev' | 'start'; cwd: string; port: number }>;
 *   readQaLockFn?: () => { pid: number; worktree?: string; port?: number; acquiredAt?: string } | null;
 *   isPidAliveFn?: (pid: number) => boolean;
 *   sleepFn?: (ms: number) => Promise<void>;
 *   nowFn?: () => number;
 *   logFn?: (msg: string) => void;
 *   pollMs?: number;
 *   waitLogEveryMs?: number;
 * }} [options]
 */
/**
 * One look, no waiting: `{ server }` for a live `next dev` in another worktree, `{ lock }` for a live
 * QA lock held by another worktree, or null. Throws when `next dev` runs in this worktree.
 */
export function findForeignDevOrQaLock(options = {}) {
  const currentCwd = path.resolve(options.currentCwd ?? process.cwd());
  const probeFn = options.probeFn ?? (() => findLiveNextDevServers());
  const readQaLockFn = options.readQaLockFn ?? (() => readQaLock());
  const isPidAliveFn = options.isPidAliveFn ?? isPidAlive;
  const devServers = probeFn();
  const sameWorktreeServer = devServers.find((s) => path.resolve(s.cwd) === currentCwd);
  if (sameWorktreeServer) {
    throw new Error(
      `[test-session-gate] Recusado: 'next dev' está rodando no mesmo worktree (${currentCwd}, PID ${sameWorktreeServer.pid}, port ${sameWorktreeServer.port}). Pare o servidor antes de rodar testes (CLAUDE.md).`,
    );
  }
  if (devServers[0]) return { server: devServers[0] };
  const qaLock = readQaLockFn();
  const foreignLock =
    qaLock &&
    qaLock.pid !== process.pid &&
    (!qaLock.worktree || path.resolve(qaLock.worktree) !== currentCwd) &&
    isPidAliveFn(qaLock.pid)
      ? qaLock
      : null;
  return foreignLock ? { lock: foreignLock } : null;
}

export async function waitForForeignDevOrQaLock(options = {}) {
  const sleepFn = options.sleepFn ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const nowFn = options.nowFn ?? (() => Date.now());
  const logFn = options.logFn ?? ((msg) => console.log(msg));
  const pollMs = options.pollMs ?? 5_000;
  const waitLogEveryMs = options.waitLogEveryMs ?? 30_000;

  const startedAt = nowFn();
  let lastLog = -waitLogEveryMs;

  for (;;) {
    const found = findForeignDevOrQaLock(options);
    const foreignServer = found?.server;
    const foreignLock = found?.lock;

    if (!foreignServer && !foreignLock) {
      return;
    }

    const elapsedMs = nowFn() - startedAt;
    if (nowFn() - lastLog >= waitLogEveryMs) {
      const waitedSec = Math.round(elapsedMs / 1000);
      if (foreignServer) {
        logFn(
          `[test-session-gate] Aguardando término de 'next dev' em outro worktree (${foreignServer.cwd}, PID ${foreignServer.pid}, port ${foreignServer.port}) há ${waitedSec}s…`,
        );
      } else if (foreignLock) {
        logFn(
          `[test-session-gate] Aguardando liberação do QA lock (${foreignLock.worktree ?? 'outro worktree'}, PID ${foreignLock.pid}) há ${waitedSec}s…`,
        );
      }
      lastLog = nowFn();
    }

    await sleepFn(pollMs);
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun && process.argv.includes('--assert-no-dev')) {
  const callerIdx = process.argv.indexOf('--assert-no-dev') + 1;
  const caller =
    callerIdx < process.argv.length && !process.argv[callerIdx].startsWith('--')
      ? process.argv[callerIdx]
      : 'git push';
  const procRootIdx = process.argv.indexOf('--proc-root');
  const procRoot =
    procRootIdx !== -1 && process.argv[procRootIdx + 1]
      ? process.argv[procRootIdx + 1]
      : process.env.DEV_SERVER_PROBE_PROC_ROOT;
  const servers = findLiveNextDevServers({ procRoot });
  if (servers.length > 0) {
    console.error(formatDevServerRefusal(servers, caller));
    process.exit(1);
  }
}
