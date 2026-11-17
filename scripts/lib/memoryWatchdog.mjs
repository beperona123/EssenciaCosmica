/**
 * Pure decisions of the devenv memory watchdog (openspec fix-devenv-memory-freeze, design D1 and D4).
 * The devcontainer freezes at its cgroup's memory.max (0 swap: the kernel thrashes page cache
 * instead of killing anything). This module reads the cgroup signals, counts strikes and picks
 * which process groups may be stopped; `scripts/devenv-watchdog.mjs` does the I/O.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

export const DEFAULT_THRESHOLDS = Object.freeze({
  /** Share of memory.max held as anonymous memory that counts as a strike. */
  anonShare: 0.92,
  /** memory.pressure `full avg10` (% of time every task stalled) that counts as a strike. */
  psiFull10: 20,
  /** Strikes in a row before the next level. */
  strikes: 3,
  /** Without strikes for this long, the level goes back to 0. */
  quietResetMs: 60_000,
  /**
   * Minimum time between two actions: longer than level 1's SIGINT-to-SIGKILL grace (10 s) plus
   * the time the kernel needs to reclaim, so a level only fires if the previous one did not help.
   */
  escalateAfterMs: 20_000,
});

/** Parses cgroup v2 `memory.max`, `memory.stat` and `memory.pressure` contents. */
export function parseCgroup({ max, stat, pressure }) {
  const maxText = String(max).trim();
  const maxBytes = maxText === 'max' ? null : Number(maxText);
  const anonBytes = Number(/^anon\s+(\d+)/m.exec(stat)?.[1] ?? 0);
  const psiFull10 = Number.parseFloat(/^full\s+avg10=([\d.]+)/m.exec(pressure)?.[1] ?? '0');
  return { maxBytes: Number.isFinite(maxBytes) ? maxBytes : null, anonBytes, psiFull10 };
}

/**
 * Reads the devenv cgroup (`root`, default `/sys/fs/cgroup`): the one reader shared by the watchdog
 * and the test-session gate (fix-devenv-memory-followups). Missing `memory.pressure` or
 * `memory.swap.current` count as 0. An unreadable `memory.max`/`memory.stat` reports no limit, or
 * throws with `strict` (the watchdog: blind must be loud).
 */
export function readCgroupMemory(root = '/sys/fs/cgroup', { strict = false } = {}) {
  const read = (file, fallback) => {
    try {
      return readFileSync(path.join(root, file), 'utf8');
    } catch {
      return fallback;
    }
  };
  const max = read('memory.max', null);
  const stat = read('memory.stat', null);
  if (max === null || stat === null) {
    if (strict) throw new Error(`cannot read ${path.join(root, max === null ? 'memory.max' : 'memory.stat')}`);
    return { maxBytes: null, anonBytes: 0, psiFull10: 0, swapBytes: 0 };
  }
  const sample = parseCgroup({ max, stat, pressure: read('memory.pressure', '') });
  const swapBytes = Number(read('memory.swap.current', '0').trim());
  return { ...sample, swapBytes: Number.isFinite(swapBytes) ? swapBytes : 0 };
}

export function initialState() {
  return { strikes: 0, level: 0, lastStrikeAt: null, lastActionAt: null };
}

function isStrike(sample, t) {
  if (sample.psiFull10 >= t.psiFull10) return true;
  return sample.maxBytes !== null && sample.anonBytes >= t.anonShare * sample.maxBytes;
}

/**
 * One sample in, the new state and the level to act on (1 tests, 2 qa:dev, 3 pause orq), or null.
 */
export function nextState(state, sample, nowMs, t = DEFAULT_THRESHOLDS) {
  if (isStrike(sample, t)) {
    const strikes = state.strikes + 1;
    const settled = state.lastActionAt === null || nowMs - state.lastActionAt >= t.escalateAfterMs;
    if (strikes >= t.strikes && settled && state.level < 3) {
      const level = state.level + 1;
      return { state: { strikes: 0, level, lastStrikeAt: nowMs, lastActionAt: nowMs }, action: level };
    }
    return { state: { ...state, strikes, lastStrikeAt: nowMs }, action: null };
  }
  const quiet = state.lastStrikeAt === null || nowMs - state.lastStrikeAt >= t.quietResetMs;
  return {
    state: quiet ? initialState() : { ...state, strikes: 0 },
    action: null,
  };
}

const base = (file) => String(file ?? '').split('/').pop();

/**
 * The program a process runs: argv[0], or the script for `node <script>`. Classification looks only
 * at this and its subcommand, never at words inside a shell command line (a drill on 2026-11-17
 * signalled the supervisor's own shells because their `bash -c` text mentioned jest).
 */
function program(argv) {
  const exe = String(argv[0] ?? '');
  const isNode = base(exe) === 'node' || base(exe) === 'nodejs';
  return { exe, script: isNode ? String(argv[1] ?? '') : '', sub: String(argv[isNode ? 2 : 1] ?? '') };
}

/** `protected` processes are never signalled; `test` ones may be stopped at level 1. */
export function classifyProcess(argv) {
  const { exe, script, sub } = program(argv);
  const exeName = base(exe);
  if (
    exe.includes('/.vscode-server/') ||
    script.includes('/.vscode-server/') ||
    ['claude', 'agy', 'docker-init', 'sshd', 'redis-server'].includes(exeName) ||
    (exeName === 'ao' && sub === 'daemon') ||
    /^postgres(?::|$)/.test(exe) ||
    script.includes('/claude-code/') ||
    script.endsWith('/claude')
  ) {
    return 'protected';
  }
  if (
    script.endsWith('/.bin/jest') ||
    script.includes('/jest-worker/') ||
    (script.endsWith('/.bin/playwright') && sub === 'test') ||
    (script.endsWith('/.bin/next') && (sub === 'build' || sub === 'start')) ||
    ((/chrom|headless_shell/.test(exeName)) && argv.some((arg) => String(arg).startsWith('--headless')))
  ) {
    return 'test';
  }
  return 'other';
}

/**
 * Process groups to stop at level 1: groups with a test process and no protected member, minus the
 * excluded ones (the qa:dev server's group, handled at level 2). Sorted by pgid.
 */
export function pickTestGroups(procs, { excludePgids = [] } = {}) {
  const groups = new Map();
  for (const proc of procs) {
    const group = groups.get(proc.pgid) ?? { test: false, protected: false };
    const kind = classifyProcess(proc.argv);
    if (kind === 'test') group.test = true;
    if (kind === 'protected') group.protected = true;
    groups.set(proc.pgid, group);
  }
  const excluded = new Set(excludePgids);
  return [...groups.entries()]
    .filter(([pgid, group]) => group.test && !group.protected && !excluded.has(pgid) && pgid > 1)
    .map(([pgid]) => pgid)
    .sort((a, b) => a - b);
}
