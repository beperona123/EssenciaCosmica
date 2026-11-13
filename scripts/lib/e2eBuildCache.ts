/**
 * Reuses the e2e production build (`.next-e2e/`) when nothing that can change it moved
 * (openspec e2e-build-cache). Every `npm run test:e2e` used to run a full `next build` first
 * (~1.5 min on this container), even when only an e2e spec changed between two runs.
 *
 * The fingerprint is deliberately conservative: every tracked file counts as a build input
 * unless it is known never to reach the bundle (tests, docs, agent files, CI, dev scripts),
 * uncommitted and untracked files count by content, and so do the `.env*` files Next loads,
 * the build env and the Node version. A false miss costs one rebuild; a false hit would run
 * e2e against stale code, so anything unknown invalidates.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const NON_BUILD_PREFIXES = [
  'tests/',
  'docs/',
  'openspec/',
  'scripts/',
  '.agents/',
  '.claude/',
  '.cursor/',
  '.devin/',
  '.github/',
  '.husky/',
  '.vscode/',
];

const NON_BUILD_PATTERNS = [
  /\.(spec|test)\.[cm]?[jt]sx?$/,
  /(^|\/)__tests__\//,
  /\.md$/i,
  /^playwright\.[^/]+$/,
  /^jest\.[^/]+$/,
];

/** The `.env*` files `next build` reads (plus `.env.test`, which the e2e build is run with). */
const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local', '.env.test', '.env.test.local'];

/** True when `file` (repo-relative, forward slashes) can change the e2e build output. */
export function isBuildInput(file: string): boolean {
  if (NON_BUILD_PREFIXES.some((prefix) => file.startsWith(prefix))) return false;
  return !NON_BUILD_PATTERNS.some((pattern) => pattern.test(file));
}

export interface BuildInputs {
  /** `[path, content id]`: the index blob for clean files, a content hash for dirty ones. */
  files: Array<[string, string]>;
  /** Content hash per `.env*` file that exists. */
  envFiles: Record<string, string>;
}

export interface FingerprintInput extends BuildInputs {
  env: Record<string, string | undefined>;
  nodeVersion: string;
}

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

export function e2eBuildFingerprint(input: FingerprintInput): string {
  const files = [...input.files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const envFiles = Object.entries(input.envFiles).sort(([a], [b]) => (a < b ? -1 : 1));
  const env = Object.entries(input.env)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return sha256(JSON.stringify({ files, envFiles, env, node: input.nodeVersion }));
}

function gitNul(cwd: string, args: readonly string[]): string[] {
  const out = execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return out.toString('utf8').split('\0').filter(Boolean);
}

/** Reads the build inputs of the git checkout at `cwd` (tracked, modified, deleted and untracked). */
export function collectBuildInputs(cwd: string): BuildInputs {
  const byPath = new Map<string, string>();
  for (const line of gitNul(cwd, ['ls-files', '-s', '-z'])) {
    // `<mode> <blob> <stage>\t<path>`
    const tab = line.indexOf('\t');
    const file = line.slice(tab + 1);
    if (isBuildInput(file)) byPath.set(file, line.slice(0, tab).split(' ')[1] ?? '');
  }
  // Working-tree changes the index doesn't hold yet: modified, deleted, untracked (not ignored).
  for (const file of gitNul(cwd, ['ls-files', '-z', '-m', '-d', '-o', '--exclude-standard'])) {
    if (!isBuildInput(file)) continue;
    const abs = path.join(cwd, file);
    byPath.set(file, existsSync(abs) ? `wt:${sha256(readFileSync(abs))}` : 'deleted');
  }
  const envFiles: Record<string, string> = {};
  for (const name of ENV_FILES) {
    const abs = path.join(cwd, name);
    if (existsSync(abs)) envFiles[name] = sha256(readFileSync(abs));
  }
  return { files: [...byPath.entries()], envFiles };
}

export interface WebServerPlanInput {
  /** `PLAYWRIGHT_SKIP_BUILD` (CI builds in an earlier step). */
  skipBuild: boolean;
  /** `E2E_FORCE_BUILD`: always rebuild. */
  forceBuild: boolean;
  /** This run's fingerprint, or null when it could not be computed. */
  current: string | null;
  /** The fingerprint recorded by the last successful build, or null. */
  recorded: string | null;
  /** The build output exists (`<distDir>/BUILD_ID`). */
  buildIdPresent: boolean;
  buildCommand: string;
  startCommand: string;
  fingerprintFile: string;
}

export interface WebServerPlan {
  command: string;
  reused: boolean;
  reason: string;
}

function nodeEval(js: string): string {
  return `node -e '${js}'`;
}

export function planE2eWebServer(input: WebServerPlanInput): WebServerPlan {
  if (input.skipBuild) return { command: input.startCommand, reused: false, reason: 'PLAYWRIGHT_SKIP_BUILD set' };
  let reason: string;
  if (input.forceBuild) reason = 'E2E_FORCE_BUILD set';
  else if (!input.current) reason = 'fingerprint unavailable';
  else if (!input.buildIdPresent) reason = 'no previous build';
  else if (input.recorded !== input.current) reason = input.recorded ? 'build inputs changed' : 'no recorded fingerprint';
  else return { command: input.startCommand, reused: true, reason: `build inputs unchanged (${input.current.slice(0, 12)})` };

  const file = JSON.stringify(input.fingerprintFile);
  const steps = [nodeEval(`require("fs").rmSync(${file},{force:true})`), input.buildCommand];
  if (input.current) steps.push(nodeEval(`require("fs").writeFileSync(${file},${JSON.stringify(input.current)})`));
  steps.push(input.startCommand);
  return { command: steps.join(' && '), reused: false, reason };
}
