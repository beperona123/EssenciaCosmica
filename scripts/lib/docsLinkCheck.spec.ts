import path from 'node:path';
import { checkDocumentContent, isPrivatePath } from './docsLinkCheck';

describe('docsLinkCheck', () => {
  const repoRoot = '/repo';
  const npmScripts = new Set(['dev', 'test:unit', 'docs:check', 'db:migrate']);
  const existing = new Set([
    '/repo/README.md',
    '/repo/README.pt-BR.md',
    '/repo/CONTRIBUTING.md',
    '/repo/SECURITY.md',
    '/repo/LICENSE',
    '/repo/docs/ai-workflow.md',
    '/repo/docs/architecture/architecture.svg',
    '/repo/public/images/hero_desejo_desktop.webp',
  ]);
  const pathExists = (abs: string) => existing.has(path.normalize(abs));

  it('passes valid relative links, external links, anchors, and known npm scripts', () => {
    const content = [
      '# Essencia Cosmica',
      '[Português](README.pt-BR.md)',
      '[Workflow](docs/ai-workflow.md#how-it-works)',
      '[Live](https://lojaessenciacosmica.com.br)',
      '<img src="docs/architecture/architecture.svg" alt="Arch">',
      '```bash',
      'npm run db:migrate && npm run dev',
      '```',
    ].join('\n');

    const violations = checkDocumentContent({
      file: 'README.md',
      content,
      repoRoot,
      npmScripts,
      pathExists,
    });

    expect(violations).toEqual([]);
  });

  it('flags broken relative links and missing HTML assets', () => {
    const content = [
      'See [Missing](docs/does-not-exist.md).',
      '<img src="docs/assets/missing.webp" alt="missing">',
    ].join('\n');

    const violations = checkDocumentContent({
      file: 'README.md',
      content,
      repoRoot,
      npmScripts,
      pathExists,
    });

    expect(violations.map((v) => ({ kind: v.kind, target: v.target }))).toEqual([
      { kind: 'broken-link', target: 'docs/does-not-exist.md' },
      { kind: 'broken-link', target: 'docs/assets/missing.webp' },
    ]);
  });

  it('rejects links and backtick mentions pointing to private/internal paths', () => {
    const content = [
      'Read [Board](docs/board/MVP-BOARD.md) and [Spec](openspec/WORKFLOW.md).',
      'Also check `INCIDENTS.md`, `DEVENVIRONMENT.md`, `AGENTS.md`, and `docs/qa/report.md`.',
    ].join('\n');

    const violations = checkDocumentContent({
      file: 'README.md',
      content,
      repoRoot,
      npmScripts,
      pathExists: () => true,
    });

    expect(violations.every((v) => v.kind === 'private-path')).toBe(true);
    expect(violations.map((v) => v.target)).toEqual([
      'docs/board/MVP-BOARD.md',
      'openspec/WORKFLOW.md',
      'INCIDENTS.md',
      'DEVENVIRONMENT.md',
      'AGENTS.md',
      'docs/qa/report.md',
    ]);
  });

  it('rejects unknown npm run script names even inside fenced code blocks', () => {
    const content = [
      '```bash',
      'npm run dev',
      'npm run nonexistent:script',
      '```',
    ].join('\n');

    const violations = checkDocumentContent({
      file: 'README.md',
      content,
      repoRoot,
      npmScripts,
      pathExists,
    });

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      kind: 'unknown-script',
      target: 'nonexistent:script',
      line: 3,
    });
  });

  it('resolves relative links from nested docs/ files correctly', () => {
    const content = 'Back to [README](../README.md) or [Board](board/MVP-BOARD.md).';
    const violations = checkDocumentContent({
      file: 'docs/ai-workflow.md',
      content,
      repoRoot,
      npmScripts,
      pathExists,
    });

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      kind: 'private-path',
      target: 'docs/board/MVP-BOARD.md',
    });
  });

  it('identifies private path prefixes accurately', () => {
    expect(isPrivatePath('openspec/changes/foo/proposal.md')).toBe(true);
    expect(isPrivatePath('docs/orchestration/HANDOFF.md')).toBe(true);
    expect(isPrivatePath('docs/internal/secret.md')).toBe(true);
    expect(isPrivatePath('docs/ai-workflow.md')).toBe(false);
    expect(isPrivatePath('CONTRIBUTING.md')).toBe(false);
  });
});
