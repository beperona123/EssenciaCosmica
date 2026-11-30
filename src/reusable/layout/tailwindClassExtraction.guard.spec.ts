/**
 * @jest-environment node
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';
import { Scanner } from '@tailwindcss/oxide';

/**
 * fix-header-hidden-railway-css: Tailwind only emits a class it finds as a whole token in the sources.
 * In `` `… z-[60]${flag ? ' x' : ''}` `` the `${` is glued to the class, so `z-[60]` is never emitted:
 * the production header lost its layer and the hero covered it. Local builds hid this because
 * `openspec/` and `docs/` mention `z-[60]` (Railway's .dockerignore drops them; globals.css now
 * excludes them too).
 */
const SRC = path.join(__dirname, '..', '..');
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full);
    return /\.tsx$/.test(name) && !/\.spec\.tsx$/.test(name) ? [full] : [];
  });

const candidates = (content: string): string[] =>
  new Scanner({}).getCandidatesWithPositions({ content, extension: 'tsx' }).map((c) => c.candidate);

describe('Tailwind sees every class the components use', () => {
  it('no className template literal glues a class to ${', () => {
    const glued = /className=\{`[^`]*[A-Za-z0-9)\]]\$\{/;
    const offenders = sourceFiles(SRC)
      .filter((file) => glued.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it("extracts the public header's layer class from PublicHeader itself", () => {
    const code = readFileSync(path.join(__dirname, 'PublicHeader.tsx'), 'utf8');
    expect(candidates(code)).toEqual(expect.arrayContaining(['fixed', 'z-[60]']));
  });
});
