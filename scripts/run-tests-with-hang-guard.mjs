#!/usr/bin/env node
/**
 * Wraps a Jest or Playwright invocation and bounds how long the process may
 * run *after* it reports its own test-run summary. Guards a specific failure mode:
 * every test can report passed while the process still refuses to exit
 * because something (an unmocked real Redis/Postgres connection, most
 * recently) left a handle open — a plain `jest` call then hangs forever with
 * no further output, silently blocking anything chained after it
 * (`npm run test:all`).
 *
 * This is deliberately NOT `--forceExit`: forceExit makes a real leak look
 * like a clean pass. This wrapper still fails loudly and non-zero when a
 * hang is detected — it just bounds how long "loudly" takes to arrive.
 *
 * Usage (see package.json's `test:unit` / `test:integration`, and the e2e shard
 * jobs in .github/workflows/ci-cd.yml):
 *   node scripts/run-tests-with-hang-guard.mjs <command> [...args]
 * Playwright must run with a reporter that prints a summary (`list`, `line` or
 * `dot`, e.g. `--reporter=list,blob`); `blob` or `html` alone print none, so the
 * guard would never arm.
 *
 * See openspec/specs/test-suite-integrity/spec.md and
 * openspec/changes/test-suite-hang-hardening/design.md D3.
 */
import { spawn } from 'node:child_process';

// Once Jest's own summary line has printed, wait this long for output to go
// quiet before arming the hang-guard bound below — so a summary line
// immediately followed by more legitimate output (e.g. an open-handle
// warning that's part of a still-terminating process) doesn't get killed
// mid-shutdown.
const QUIET_MS = 1_000;
// The actual bound, once armed: generous relative to this suite's real run
// time (unit ~25s, integration on the order of tens of seconds), so it never
// fires on a healthy run, but short enough that a hang is caught within one
// sitting instead of discovered an hour later.
// HANG_GUARD_MS overrides it for this script's own spec only.
const HANG_GUARD_MS = Number(process.env.HANG_GUARD_MS) || 3 * 60 * 1000;
const GRACE_KILL_MS = 5_000;

// Jest: `Test Suites: 3 passed, 3 total`. Playwright's list/line/dot reporters:
// `  85 passed (4.0m)`, `  2 failed`, `  1 flaky`… (per-test lines start with a
// status glyph or index, never a bare count).
const SUMMARY_RE = /^Test Suites:\s*\d+|^ {2}\d+ (?:passed|failed|flaky|skipped|interrupted|did not run)\b/m;

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('[run-tests-with-hang-guard] usage: node scripts/run-tests-with-hang-guard.mjs <command> [...args]');
  process.exit(1);
}

// `detached: true` makes the child the leader of its own process group, so
// it (and any of its own descendants, e.g. Jest workers) can be killed as
// one unit via a negative PID below — a plain `child.kill()` only signals
// the direct child and can orphan a worker still holding a real DB/Redis
// connection.
const child = spawn(command, args, { stdio: ['inherit', 'pipe', 'pipe'], env: process.env, detached: true });

function killGroup(signal) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

let sawSummary = false;
let quietTimer = null;
let hangGuardTimer = null;
let settled = false;

function onChunk(stream, chunk) {
  stream.write(chunk);
  if (settled) return;

  // Strip ANSI colors first: Playwright colors the counts when FORCE_COLOR is set.
  if (!sawSummary && SUMMARY_RE.test(chunk.toString().replace(/\x1b\[[0-9;]*m/g, ''))) {
    sawSummary = true;
  }
  if (sawSummary) {
    // Any output resets the "gone quiet" debounce — but once the hang-guard
    // bound itself is armed, it runs to completion regardless of further
    // sporadic output (that's the actual "your bound is up" contract).
    if (quietTimer) clearTimeout(quietTimer);
    if (!hangGuardTimer) quietTimer = setTimeout(armHangGuard, QUIET_MS);
  }
}

function armHangGuard() {
  if (hangGuardTimer || settled) return;
  hangGuardTimer = setTimeout(onHangDetected, HANG_GUARD_MS);
}

function onHangDetected() {
  if (settled) return;
  console.error(
    `\n[run-tests-with-hang-guard] "${command} ${args.join(' ')}" reported its test-run ` +
      `summary but did not exit within ${HANG_GUARD_MS / 1000}s afterward. This almost always ` +
      'means something (a real DB/Redis connection, an open timer, …) was left open and is ' +
      "keeping Node's event loop alive — killing the process rather than hanging indefinitely.\n" +
      'Re-run the same command with --detectOpenHandles to see what is still open.\n',
  );
  killGroup('SIGTERM');
  // killGroup() itself already no-ops once the child has exited (it checks
  // child.exitCode/signalCode), so no extra guard is needed here — unlike
  // `settled` below, which flips true right away and would otherwise make
  // this escalation unreachable regardless of whether the child actually
  // died from SIGTERM.
  setTimeout(() => killGroup('SIGKILL'), GRACE_KILL_MS);
  settled = true;
  process.exitCode = 1;
}

child.stdout.on('data', (chunk) => onChunk(process.stdout, chunk));
child.stderr.on('data', (chunk) => onChunk(process.stderr, chunk));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    killGroup(signal);
  });
}

child.on('exit', (code, signal) => {
  if (settled) return; // already handled by the hang guard
  settled = true;
  if (quietTimer) clearTimeout(quietTimer);
  if (hangGuardTimer) clearTimeout(hangGuardTimer);
  process.exitCode = code ?? (signal ? 1 : 0);
});
