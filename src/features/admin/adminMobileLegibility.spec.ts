import fs from 'fs';
import path from 'path';

/**
 * admin-mobile-detail-and-forms 2.2 (MA-12/13/14): the admin must stay legible and tappable on a
 * phone. jsdom has no layout, so this pins the source rules the e2e audit (admin-mobile.e2e.ts,
 * 390x844) measures in a real browser: no text under 14 px except badges, no faded text under
 * AA, and the scoped touch-size sheet wired into the admin shell.
 */
const ROOT = path.resolve(__dirname, '../../..');
const DIRS = ['src/app/admin', 'src/features/admin'];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      out.push(...sources(rel));
    } else if (/\.tsx$/.test(entry.name) && !/\.(spec|test)\.tsx$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

const FILES = DIRS.flatMap(sources);

function offenders(pattern: RegExp): string[] {
  return FILES.flatMap((file) => {
    const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n');
    return lines.flatMap((line, i) => (pattern.test(line) ? [`${file}:${i + 1}`] : []));
  });
}

describe('admin legibility on a phone', () => {
  it('uses no text smaller than 12 px', () => {
    expect(offenders(/text-\[(?:[0-9]|1[01])px\]/)).toEqual([]);
  });

  it('fades no text below AA: no text-umber/10..70 and no opacity-40/50/60 on text', () => {
    expect(offenders(/text-umber\/(?:[1-6][0-9]|70)\b/)).toEqual([]);
    expect(offenders(/\btext-[a-z-]+\b[^"'`]*(?<![:\w-])opacity-(?:40|50|60)\b|(?<![:\w-])opacity-(?:40|50|60)\b[^"'`]*\btext-(?:xs|sm|umber)\b/)).toEqual([]);
  });
});

describe('admin touch sheet', () => {
  const readCss = () => fs.readFileSync(path.join(ROOT, 'src/features/admin/admin-touch.css'), 'utf8');

  it('is scoped to the admin shell, so the storefront Button and Input keep their sizes', () => {
    const css = readCss();
    const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g) ?? [];
    const rules = selectors.map((s) => s.trim()).filter((s) => !s.startsWith('@'));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule.startsWith('[data-admin]')).toBe(true);
  });

  it('applies on a phone or any touch screen and sets 44 px controls and a 14 px text floor', () => {
    const css = readCss();
    expect(css).toMatch(/@media \(max-width: 767px\), \(pointer: coarse\)/);
    expect(css).toMatch(/min-height: 2\.75rem/);
    expect(css).toMatch(/font-size: 0\.875rem/);
    expect(css).toMatch(/\[data-badge\]/);
    // The fixed form bar must not cover the end of the page.
    expect(css).toMatch(/main:has\(\[data-testid="admin-form-actions"\]\)\s*\{\s*padding-bottom: 6rem/);
  });

  it('is loaded by the admin layout, which carries the data-admin scope', () => {
    const layout = fs.readFileSync(path.join(ROOT, 'src/app/admin/(dashboard)/layout.tsx'), 'utf8');
    expect(layout).toContain("@/features/admin/admin-touch.css");
    expect(layout).toMatch(/<div[^>]*data-admin/);
  });
});
