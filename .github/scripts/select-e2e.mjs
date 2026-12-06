#!/usr/bin/env node
/**
 * Picks the e2e spec files a change needs (openspec e2e-affected-selection). The local merge
 * gate (`npm run pr:gate`, openspec ci-minutes-audit) pipes it the changes against
 * `origin/main` and runs `npm run test:e2e` with the result:
 *
 *   git -c core.quotePath=false diff --name-only origin/main... | EVENT_NAME=pull_request node select-e2e.mjs [--map tests/e2e/e2e-map.json] [--root .]
 *
 * Prints `e2e_mode` (`full` | `selected` | `none`) and `e2e_files` (space-separated, empty
 * unless `selected`) as `key=value` lines. Without EVENT_NAME=pull_request it always prints
 * `full`.
 *
 * `--pr-tier` (the local PR gate, openspec test-gate-fast-pr-tier): the PR never runs the whole
 * suite. `full` becomes `fallback`, the map's `prFallback` list plus the changed specs, and a
 * `selected` list longer than that is capped to it. The weekly CI run keeps the full suite.
 * A missing or empty `prFallback` exits 1 instead of falling back to `full`.
 *
 * Fail-safe by construction: anything but a pull request, any unreadable input, any
 * global file and any file the map doesn't know means `full`. Per changed file, the first
 * matching rule wins (design D3, reordered: a changed spec isn't caught by the global
 * `tests/e2e/*.ts` helper pattern, and a unit spec inside a shared directory such as
 * `src/lib/` contributes nothing):
 *   1. a changed `tests/e2e/*.e2e.ts` runs itself
 *   2. an `ignore` match contributes nothing
 *   3. a `global` match runs the full suite
 *   4. `areas` matches add those areas' tests
 *   5. a `derived` match (shared code: `src/lib/`, `src/reusable/`, …) is resolved through
 *      the repository's import graph (ci-minutes-audit): every file that imports it,
 *      directly or not (or, for a `public/` asset, every file that names its URL), is
 *      classified by these same rules — an e2e spec runs itself, an area adds its tests, an
 *      ignored or derived file adds nothing, and a global or unknown importer runs the full
 *      suite. Nobody maintains which areas use a shared file, so the answer can't go stale.
 *   6. anything else runs the full suite
 * Node built-ins only.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FULL = { mode: 'full', files: [] };
const E2E_SPEC = /^tests\/e2e\/[A-Za-z0-9._-]+\.e2e\.ts$/;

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
  if (map.derived !== undefined && !Array.isArray(map.derived)) throw new Error('`derived` must be a list');
  return map;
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

/** Files whose imports (and text) the graph reads: source, tests, scripts and root configs. */
const SOURCE_FILE = /^(?:(?:src|tests|scripts)\/.*|[^/]+)\.(?:ts|tsx|mts|js|mjs|cjs|css)$/;
const IMPORT = /\b(?:from|import)\s*\(?\s*['"]([^'"\n]+)['"]|\brequire\(\s*['"]([^'"\n]+)['"]\s*\)/g;
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs', '.json', '.d.ts', '/index.ts', '/index.tsx', '/index.js'];

/**
 * The repository's import graph, reversed: for each file, the files that import it. Only
 * relative and `@/` (= `src/`) specifiers resolve; packages are not files of this repo.
 */
export function buildImportGraph(root) {
  const files = listFiles(root);
  const fileSet = new Set(files);
  const texts = new Map();
  const importers = new Map();
  const resolve = (from, spec) => {
    let base;
    if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`;
    else if (spec.startsWith('.')) base = path.posix.join(path.posix.dirname(from), spec);
    else return null;
    const candidates = RESOLVE_SUFFIXES.map((suffix) => base + suffix);
    // TypeScript ESM style: `./x.js` names `./x.ts`.
    if (/\.m?js$/.test(base)) candidates.push(base.replace(/\.(m?)js$/, '.$1ts'), base.replace(/\.js$/, '.tsx'));
    return candidates.find((candidate) => fileSet.has(candidate)) ?? null;
  };
  for (const file of files) {
    if (!SOURCE_FILE.test(file)) continue;
    const text = readFileSync(path.join(root, file), 'utf8');
    texts.set(file, text);
    for (const match of text.matchAll(IMPORT)) {
      const target = resolve(file, match[1] ?? match[2]);
      if (!target || target === file) continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(file);
    }
  }
  return { importers, texts };
}

export function selectE2e(changedFiles, map, root = '.') {
  if (changedFiles.length === 0) return FULL;
  const isGlobal = matcher(map.global);
  const isIgnored = matcher(map.ignore);
  const isDerived = matcher(map.derived ?? []);
  const areas = Object.values(map.areas).map((area) => ({ matches: matcher(area.paths), tests: area.tests }));
  const areaTests = (file) => areas.filter((area) => area.matches(file)).flatMap((area) => area.tests);
  let graph = null;

  /** Tests for a shared file through everything that uses it, or null for the full suite. */
  const derive = (start) => {
    graph ??= buildImportGraph(root);
    const tests = new Set();
    const queue = [];
    if (start.startsWith('public/')) {
      const url = start.slice('public'.length);
      for (const [file, text] of graph.texts) if (text.includes(url)) queue.push(file);
    }
    queue.push(...(graph.importers.get(start) ?? []));
    const seen = new Set([start]);
    while (queue.length > 0) {
      const file = queue.shift();
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...(graph.importers.get(file) ?? []));
      if (E2E_SPEC.test(file)) tests.add(file);
      else if (isIgnored(file)) continue;
      else if (isGlobal(file)) return null;
      else if (areaTests(file).length > 0) for (const test of areaTests(file)) tests.add(test);
      else if (!isDerived(file)) return null;
    }
    return tests;
  };

  const selected = new Set();
  for (const file of changedFiles) {
    if (E2E_SPEC.test(file)) {
      selected.add(file);
      continue;
    }
    if (isIgnored(file)) continue;
    if (isGlobal(file)) return FULL;
    const hits = areaTests(file);
    if (hits.length > 0) {
      for (const test of hits) selected.add(test);
      continue;
    }
    if (!isDerived(file)) return FULL;
    const derived = derive(file);
    if (derived === null) return FULL;
    for (const test of derived) selected.add(test);
  }
  return selected.size === 0 ? { mode: 'none', files: [] } : { mode: 'selected', files: [...selected].sort() };
}

/** The map's `prFallback` list; throws when it is missing, empty or not a list of strings. */
export function prFallbackOf(map) {
  const list = map.prFallback;
  if (!Array.isArray(list) || list.length === 0 || !list.every((spec) => typeof spec === 'string' && spec !== '')) {
    throw new Error('`prFallback` must list at least one spec (tests/e2e/e2e-map.json)');
  }
  return list;
}

/** The PR tier of a selection: never the whole suite (see `--pr-tier` above). */
export function prTierSelection(selection, changedFiles, map) {
  const fallback = prFallbackOf(map);
  if (selection.mode === 'none') return selection;
  const changedSpecs = changedFiles.filter((file) => E2E_SPEC.test(file));
  const capped = { mode: 'fallback', files: [...new Set([...fallback, ...changedSpecs])].sort() };
  if (selection.mode === 'full') return capped;
  return selection.files.length > fallback.length + changedSpecs.length ? capped : selection;
}

/**
 * `--check <root>`: problems that would let the map rot (the guard spec runs this). Every
 * `tests/e2e/*.e2e.ts` must be named by an area, every named spec must exist, and every
 * `global`/`derived`/`areas` glob must match at least one file.
 */
function checkMap(root, map) {
  const files = listFiles(root);
  const fileSet = new Set(files);
  const specs = files.filter((file) => E2E_SPEC.test(file));
  const named = new Set(Object.values(map.areas).flatMap((area) => area.tests));
  const problems = [
    ...specs.filter((spec) => !named.has(spec)).map((spec) => `unmapped e2e spec (add it to an area): ${spec}`),
    ...[...named].filter((spec) => !fileSet.has(spec)).map((spec) => `area names a missing spec: ${spec}`),
  ];
  // Required only by `--pr-tier`; when present, every spec it names must exist.
  if (map.prFallback !== undefined) {
    try {
      for (const spec of prFallbackOf(map)) {
        if (!fileSet.has(spec)) problems.push(`prFallback names a missing spec: ${spec}`);
      }
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  }
  const globs = [...map.global, ...(map.derived ?? []), ...Object.values(map.areas).flatMap((area) => area.paths)];
  for (const glob of globs) {
    const pattern = globToRegExp(glob);
    if (!files.some((file) => pattern.test(file))) problems.push(`glob matches no file (moved or renamed?): ${glob}`);
  }
  return problems;
}

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index !== -1 ? process.argv[index + 1] : fallback;
}

function main() {
  const mapPath = argValue('--map', 'tests/e2e/e2e-map.json');
  const checkRoot = argValue('--check', null);
  if (checkRoot !== null) {
    const problems = checkMap(checkRoot, loadMap(mapPath));
    for (const problem of problems) console.error(problem);
    process.exit(problems.length > 0 ? 1 : 0);
  }
  let selection = FULL;
  if (process.env.EVENT_NAME === 'pull_request') {
    let changed = [];
    let map = null;
    try {
      changed = readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean);
      map = loadMap(mapPath);
      selection = selectE2e(changed, map, argValue('--root', '.'));
    } catch (err) {
      console.error(`select-e2e: ${err instanceof Error ? err.message : err}; running the full suite`);
      selection = FULL;
    }
    if (process.argv.includes('--pr-tier')) {
      try {
        if (map === null) throw new Error(`cannot read ${mapPath}`);
        selection = prTierSelection(selection, changed, map);
      } catch (err) {
        console.error(`select-e2e: ${err instanceof Error ? err.message : err}`);
        process.exit(1);
      }
    }
  }
  console.log(`e2e_mode=${selection.mode}`);
  console.log(`e2e_files=${selection.files.join(' ')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
