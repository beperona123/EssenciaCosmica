#!/usr/bin/env node
/**
 * Wraps a Jest invocation and bounds how long the process may run *after*
 * Jest reports its own test-run summary. Guards a specific failure mode:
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
 * Usage (see package.json's `test:unit` / `test:integration`):
 *   node scripts/run-tests-with-hang-guard.mjs <command> [...args]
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
const HANG_GUARD_MS = 3 * 60 * 1000;
const GRACE_KILL_MS = 5_000;

const SUMMARY_RE = /^Test Suites:\s*\d+/m;

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('[run-tests-with-hang-guard] usage: node scripts/run-tests-with-hang-guard.mjs <command> [...args]');
  process.exit(1);
}

const child = spawn(command, args, { stdio: ['inherit', 'pipe', 'pipe'], env: process.env });

let sawSummary = false;
let quietTimer = null;
let hangGuardTimer = null;
let settled = false;

function onChunk(stream, chunk) {
  stream.write(chunk);
  if (settled) return;

  if (!sawSummary && SUMMARY_RE.test(chunk.toString())) {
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
  child.kill('SIGTERM');
  setTimeout(() => {
    if (!settled) child.kill('SIGKILL');
  }, GRACE_KILL_MS);
  settled = true;
  process.exitCode = 1;
}

child.stdout.on('data', (chunk) => onChunk(process.stdout, chunk));
child.stderr.on('data', (chunk) => onChunk(process.stderr, chunk));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill(signal);
  });
}

child.on('exit', (code, signal) => {
  if (settled) return; // already handled by the hang guard
  settled = true;
  if (quietTimer) clearTimeout(quietTimer);
  if (hangGuardTimer) clearTimeout(hangGuardTimer);
  process.exitCode = code ?? (signal ? 1 : 0);
});
