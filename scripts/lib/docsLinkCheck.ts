import fs from 'node:fs';
import path from 'node:path';

export const PUBLIC_DOCS = [
  'README.md',
  'README.pt-BR.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'docs/README.md',
  'docs/arquitetura.md',
  'docs/dados.md',
  'docs/sistemas.md',
  'docs/setup.md',
  'docs/ai-workflow.md',
] as const;

export const PRIVATE_PATH_PATTERNS: readonly RegExp[] = [
  /^openspec(?:\/|$)/,
  /^docs\/board(?:\/|$)/,
  /^docs\/orchestration(?:\/|$)/,
  /^docs\/qa(?:\/|$)/,
  /^docs\/internal(?:\/|$)/,
  /^docs\/handoff(?:\/|$)/,
  /^docs\/pending(?:\/|$)/,
  /^docs\/fiscal(?:\/|$)/,
  /^docs\/PRODUCTION_PLATFORM\.md$/,
  /^INCIDENTS\.md$/,
  /^DEVENVIRONMENT\.md$/,
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
];

export interface DocLinkViolation {
  readonly file: string;
  readonly line: number;
  readonly kind: 'broken-link' | 'private-path' | 'unknown-script';
  readonly target: string;
  readonly message: string;
}

const MARKDOWN_LINK_RE = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const HTML_SRC_HREF_RE = /\b(?:src|href)="([^"]+)"/g;
const BACKTICK_PATH_RE = /`([A-Za-z0-9_./-]+\.(?:md|ts|tsx|js|mjs|json|yml|yaml|svg|webp|png|prisma)|(?:openspec|docs)\/[A-Za-z0-9_./-]+)`/g;
const NPM_RUN_RE = /\bnpm run ([a-zA-Z0-9:_-]+)/g;

function isExternalUrl(target: string): boolean {
  return /^(?:https?:|mailto:|tel:|#|data:)/i.test(target);
}

function stripAnchorAndQuery(target: string): string {
  return target.split('#')[0].split('?')[0];
}

function toRepoRelative(fromFile: string, rawTarget: string): string {
  const clean = stripAnchorAndQuery(rawTarget);
  if (clean.startsWith('/')) {
    return clean.slice(1);
  }
  const baseDir = path.posix.dirname(fromFile.replace(/\\/g, '/'));
  return path.posix.normalize(path.posix.join(baseDir === '.' ? '' : baseDir, clean));
}

export function isPrivatePath(repoRelPath: string): boolean {
  const normalized = repoRelPath.replace(/\\/g, '/').replace(/^\.\//, '');
  return PRIVATE_PATH_PATTERNS.some((re) => re.test(normalized));
}

export function checkDocumentContent(opts: {
  readonly file: string;
  readonly content: string;
  readonly repoRoot: string;
  readonly npmScripts: ReadonlySet<string>;
  readonly pathExists?: (absPath: string) => boolean;
}): DocLinkViolation[] {
  const { file, content, repoRoot, npmScripts } = opts;
  const exists = opts.pathExists ?? ((abs: string) => fs.existsSync(abs));
  const violations: DocLinkViolation[] = [];
  const lines = content.split('\n');
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const lineNum = i + 1;
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }

    // Check `npm run <script>` anywhere (including inside code blocks)
    for (const match of line.matchAll(NPM_RUN_RE)) {
      const scriptName = match[1];
      if (!npmScripts.has(scriptName)) {
        violations.push({
          file,
          line: lineNum,
          kind: 'unknown-script',
          target: scriptName,
          message: `Unknown npm script "npm run ${scriptName}" (not in package.json)`,
        });
      }
    }

    if (inCodeFence) continue;

    // Markdown links & images
    for (const match of line.matchAll(MARKDOWN_LINK_RE)) {
      const raw = match[1];
      if (isExternalUrl(raw)) continue;
      const clean = stripAnchorAndQuery(raw);
      if (!clean) continue;
      const rel = toRepoRelative(file, clean);
      if (isPrivatePath(rel)) {
        violations.push({
          file,
          line: lineNum,
          kind: 'private-path',
          target: rel,
          message: `Public doc links to private/internal path "${rel}"`,
        });
        continue;
      }
      if (!exists(path.join(repoRoot, rel))) {
        violations.push({
          file,
          line: lineNum,
          kind: 'broken-link',
          target: rel,
          message: `Broken relative link "${raw}" (resolved to "${rel}")`,
        });
      }
    }

    // HTML src/href attributes
    for (const match of line.matchAll(HTML_SRC_HREF_RE)) {
      const raw = match[1];
      if (isExternalUrl(raw)) continue;
      const clean = stripAnchorAndQuery(raw);
      if (!clean) continue;
      const rel = toRepoRelative(file, clean);
      if (isPrivatePath(rel)) {
        violations.push({
          file,
          line: lineNum,
          kind: 'private-path',
          target: rel,
          message: `Public doc references private/internal path "${rel}"`,
        });
        continue;
      }
      if (!exists(path.join(repoRoot, rel))) {
        violations.push({
          file,
          line: lineNum,
          kind: 'broken-link',
          target: rel,
          message: `Broken HTML asset/link "${raw}" (resolved to "${rel}")`,
        });
      }
    }

    // Backticked private paths
    for (const match of line.matchAll(BACKTICK_PATH_RE)) {
      const raw = match[1];
      const rel = raw.replace(/^\.\//, '');
      if (isPrivatePath(rel)) {
        violations.push({
          file,
          line: lineNum,
          kind: 'private-path',
          target: rel,
          message: `Public doc mentions private/internal path "${rel}"`,
        });
      }
    }
  }

  return violations;
}

export function checkPublicDocs(repoRoot: string, files: readonly string[] = PUBLIC_DOCS): DocLinkViolation[] {
  const pkgPath = path.join(repoRoot, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
  const npmScripts = new Set(Object.keys(pkg.scripts ?? {}));
  const violations: DocLinkViolation[] = [];

  for (const file of files) {
    const abs = path.join(repoRoot, file);
    if (!fs.existsSync(abs)) {
      violations.push({
        file,
        line: 1,
        kind: 'broken-link',
        target: file,
        message: `Required public document "${file}" is missing`,
      });
      continue;
    }
    const content = fs.readFileSync(abs, 'utf8');
    violations.push(...checkDocumentContent({ file, content, repoRoot, npmScripts }));
  }

  return violations;
}
