/**
 * `npm run check:admin-ui` — fails the build/CI step if an admin page or
 * component renders literal text through a raw HTML text tag (`<p>`, `<span>`,
 * `<h1>`–`<h4>`) instead of the shared `Typography` component
 * (`src/reusable/ui/typography.tsx`).
 *
 * Contract: `openspec/specs/admin-shipping/spec.md` — "Admin UI foundations".
 *
 * Scope, deliberately: this only flags a raw text tag that carries *literal*
 * text — a JSX text child, or a `{...}` expression that is itself a string /
 * template literal. A raw tag wrapping a non-text expression (e.g.
 * `<span>{icon}</span>`) is left alone; deciding whether an arbitrary
 * expression "is text" in general is not something a static check can do
 * reliably without false positives. Detecting "duplicated primitives" (a
 * hand-rolled element where `src/reusable/ui` already has one) is left out
 * entirely for the same reason — it needs judgement a script can't apply.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOTS = ['src/app/admin', 'src/features/admin'];
const RAW_TEXT_TAGS = new Set(['p', 'span', 'h1', 'h2', 'h3', 'h4']);
const SKIP_SUFFIXES = ['.spec.tsx', '.spec.ts', '.test.tsx', '.test.ts'];

interface Violation {
  file: string;
  line: number;
  tag: string;
}

function listTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      out.push(...listTsxFiles(full));
    } else if (entry.isFile() && full.endsWith('.tsx') && !SKIP_SUFFIXES.some((s) => full.endsWith(s))) {
      out.push(full);
    }
  }
  return out;
}

/** True if this JSX expression's payload is itself literal text. */
function isLiteralTextExpression(expr: ts.Expression): boolean {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr) || ts.isTemplateExpression(expr)) {
    return true;
  }
  if (ts.isConditionalExpression(expr)) {
    return isLiteralTextExpression(expr.whenTrue) || isLiteralTextExpression(expr.whenFalse);
  }
  return false;
}

function hasLiteralTextChild(children: ts.NodeArray<ts.JsxChild>): boolean {
  for (const child of children) {
    if (ts.isJsxText(child) && child.text.trim().length > 0) return true;
    if (ts.isJsxExpression(child) && child.expression && isLiteralTextExpression(child.expression)) return true;
  }
  return false;
}

function tagNameOf(node: ts.JsxOpeningElement | ts.JsxClosingElement): string {
  return node.tagName.getText();
}

function checkFile(file: string): Violation[] {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const violations: Violation[] = [];

  function visit(node: ts.Node) {
    if (ts.isJsxElement(node)) {
      const tag = tagNameOf(node.openingElement);
      if (RAW_TEXT_TAGS.has(tag) && hasLiteralTextChild(node.children)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        violations.push({ file, line: line + 1, tag });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return violations;
}

function main(): void {
  const files = ROOTS.flatMap((root) => (fs.existsSync(root) ? listTsxFiles(root) : []));
  const violations = files.flatMap(checkFile);

  if (violations.length > 0) {
    console.error(`✗ ${violations.length} raw text tag(s) found under ${ROOTS.join(', ')}:\n`);
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line} — raw <${v.tag}> with literal text; use <Typography as="${v.tag}" color="light-bg"> instead`);
    }
    process.exit(1);
  }

  console.log(`✓ No raw text tags under ${ROOTS.join(', ')} — all text goes through Typography.`);
}

main();
