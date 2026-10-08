#!/usr/bin/env node
/**
 * Picks the e2e spec files a pull request needs (openspec e2e-affected-selection).
 *
 *   git diff --name-only … | EVENT_NAME=pull_request node select-e2e.mjs [--map tests/e2e/e2e-map.json]
 *
 * Prints `$GITHUB_OUTPUT` lines: `e2e_mode` (`full` | `selected` | `none`), `e2e_files`
 * (space-separated, empty unless `selected`) and `e2e_shards` (a JSON array for the matrix).
 *
 * Fail-safe by construction: anything but a pull request, any unreadable input, any
 * global file and any file the map doesn't know means `full`. Per changed file, the first
 * matching rule wins (design D3, reordered: a changed spec isn't caught by the global
 * `tests/e2e/*.ts` helper pattern, and a unit spec inside a global directory such as
 * `src/lib/` doesn't force the full suite):
 *   1. a changed `tests/e2e/*.e2e.ts` runs itself
 *   2. an `ignore` match contributes nothing
 *   3. a `global` match runs the full suite
 *   4. `areas` matches add those areas' tests
 *   5. anything else runs the full suite
 * Node built-ins only: the `changes` job runs without `npm ci`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SINGLE_SHARD_MAX_FILES = 12;
const FULL = { mode: 'full', files: [] };

/** `**` matches any number of path segments (including none), `*` stays inside one. */
export function globToRegExp(glob) {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      const followedBySlash = glob[i + 2] === '/';
      source += followedBySlash ? '(?:.*/)?' : '.*';
      i += followedBySlash ? 2 : 1;
    } else if (char === '*') {
      source += '[^/]*';
    } else {
      source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

function matcher(globs) {
  const patterns = globs.map(globToRegExp);
  return (file) => patterns.some((pattern) => pattern.test(file));
}

function loadMap(mapPath) {
  const map = JSON.parse(readFileSync(mapPath, 'utf8'));
  if (!map || typeof map.areas !== 'object' || !Array.isArray(map.global) || !Array.isArray(map.ignore)) {
    throw new Error('map needs `global`, `ignore` and `areas`');
  }
  return map;
}

export function selectE2e(changedFiles, map) {
  if (changedFiles.length === 0) return FULL;
  const isGlobal = matcher(map.global);
  const isIgnored = matcher(map.ignore);
  const areas = Object.values(map.areas).map((area) => ({ matches: matcher(area.paths), tests: area.tests }));

  const selected = new Set();
  for (const file of changedFiles) {
    if (/^tests\/e2e\/[A-Za-z0-9._-]+\.e2e\.ts$/.test(file)) {
      selected.add(file);
      continue;
    }
    if (isIgnored(file)) continue;
    if (isGlobal(file)) return FULL;
    const hits = areas.filter((area) => area.matches(file));
    if (hits.length === 0) return FULL;
    for (const area of hits) for (const test of area.tests) selected.add(test);
  }
  return selected.size === 0 ? { mode: 'none', files: [] } : { mode: 'selected', files: [...selected].sort() };
}

function shardsFor(selection) {
  return selection.mode === 'selected' && selection.files.length <= SINGLE_SHARD_MAX_FILES ? [1] : [1, 2];
}

const WALK_SKIP = new Set(['node_modules', '.git', '.next', '.next-e2e', 'test-results', 'playwright-report', 'blob-report']);

/** Repository-relative paths of every file under `root`, skipping build and dependency dirs. */
function listFiles(root, dir = '') {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    if (WALK_SKIP.has(entry.name)) return [];
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFiles(root, rel) : [rel];
  });
}

/**
 * `--check <root>`: problems that would let the map rot (the guard spec runs this). Every
 * `tests/e2e/*.e2e.ts` must be named by an area, every named spec must exist, and every
 * `global`/`areas` glob must match at least one file.
 */
function checkMap(root, map) {
  const files = listFiles(root);
  const fileSet = new Set(files);
  const specs = files.filter((file) => /^tests\/e2e\/[A-Za-z0-9._-]+\.e2e\.ts$/.test(file));
  const named = new Set(Object.values(map.areas).flatMap((area) => area.tests));
  const problems = [
    ...specs.filter((spec) => !named.has(spec)).map((spec) => `unmapped e2e spec (add it to an area): ${spec}`),
    ...[...named].filter((spec) => !fileSet.has(spec)).map((spec) => `area names a missing spec: ${spec}`),
  ];
  const globs = [...map.global, ...Object.values(map.areas).flatMap((area) => area.paths)];
  for (const glob of globs) {
    const pattern = globToRegExp(glob);
    if (!files.some((file) => pattern.test(file))) problems.push(`glob matches no file (moved or renamed?): ${glob}`);
  }
  return problems;
}

function main() {
  const mapFlag = process.argv.indexOf('--map');
  const mapPath = mapFlag !== -1 ? process.argv[mapFlag + 1] : 'tests/e2e/e2e-map.json';
  const checkFlag = process.argv.indexOf('--check');
  if (checkFlag !== -1) {
    const problems = checkMap(process.argv[checkFlag + 1], loadMap(mapPath));
    for (const problem of problems) console.error(problem);
    process.exit(problems.length > 0 ? 1 : 0);
  }
  let selection = FULL;
  if (process.env.EVENT_NAME === 'pull_request') {
    try {
      const changed = readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean);
      selection = selectE2e(changed, loadMap(mapPath));
    } catch (err) {
      console.error(`select-e2e: ${err instanceof Error ? err.message : err}; running the full suite`);
      selection = FULL;
    }
  }
  console.log(`e2e_mode=${selection.mode}`);
  console.log(`e2e_files=${selection.files.join(' ')}`);
  console.log(`e2e_shards=${JSON.stringify(shardsFor(selection))}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
