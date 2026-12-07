import fs from 'node:fs';
import path from 'node:path';

/**
 * SVG security guardrail for static assets under `public/`.
 *
 * NOTE: This pattern-based scan is a heuristic guardrail for team-authored
 * static brand/icon assets, not a full SVG parser or sanitizer. It catches
 * accidental inclusion of active content (`<script>`, `on*=` event handlers,
 * `<foreignObject>`, external `http(s)://` references on `<image>`/`<use>`,
 * and `<!ENTITY`/`<!DOCTYPE` XXE declarations), especially if an SVG is ever
 * imported as a live React component via `@svgr/webpack`.
 */

const PUBLIC_ROOT = path.join(process.cwd(), 'public');

interface DangerousSvgRule {
  readonly id: string;
  readonly description: string;
  readonly pattern: RegExp;
}

const DANGEROUS_SVG_RULES: readonly DangerousSvgRule[] = [
  {
    id: 'script-tag',
    description: '<script> element',
    pattern: /<\s*script\b/i,
  },
  {
    id: 'event-handler',
    description: 'inline event-handler attribute (on[a-z]+=)',
    pattern: /\bon[a-z]+\s*=/i,
  },
  {
    id: 'foreign-object',
    description: '<foreignObject> element',
    pattern: /<\s*foreignObject\b/i,
  },
  {
    id: 'external-href-on-image-or-use',
    description: 'http(s):// href or xlink:href on <image> or <use>',
    pattern: /<\s*(?:image|use)\b[^>]*?\b(?:xlink:)?href\s*=\s*['"]?\s*https?:\/\//i,
  },
  {
    id: 'xxe-entity-or-doctype',
    description: '<!ENTITY or <!DOCTYPE declaration',
    pattern: /<!\s*(?:ENTITY|DOCTYPE)\b/i,
  },
];

export function scanSvgContentForViolations(svgContent: string): string[] {
  return DANGEROUS_SVG_RULES.filter((rule) => rule.pattern.test(svgContent)).map(
    (rule) => `${rule.id}: ${rule.description}`,
  );
}

function findSvgFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findSvgFiles(fullPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.svg')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

const svgFiles = findSvgFiles(PUBLIC_ROOT);

describe('public/**/*.svg static asset security guardrail', () => {
  it('discovers SVG files under public/', () => {
    expect(svgFiles.length).toBeGreaterThanOrEqual(3);
  });

  describe.each(
    svgFiles.map((absPath) => path.relative(process.cwd(), absPath).split(path.sep).join('/')),
  )('%s', (relPath) => {
    it('contains no active/scriptable content or external resource references', () => {
      const content = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
      expect(scanSvgContentForViolations(content)).toEqual([]);
    });
  });

  describe('scanner heuristic rules (self-test)', () => {
    it.each([
      ['<svg><script>alert(1)</script></svg>', 'script-tag'],
      ['<svg onload="alert(1)"><path d="M0 0"/></svg>', 'event-handler'],
      ['<svg><rect onclick = "evil()" /></svg>', 'event-handler'],
      ['<svg><foreignObject><body><iframe/></body></foreignObject></svg>', 'foreign-object'],
      ['<svg><image href="https://evil.example/x.svg" /></svg>', 'external-href-on-image-or-use'],
      [
        '<svg><use xlink:href="http://evil.example/sprite.svg#icon" /></svg>',
        'external-href-on-image-or-use',
      ],
      ['<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg/>', 'xxe-entity-or-doctype'],
    ])('detects dangerous pattern in %s (%s)', (payload, expectedRuleId) => {
      const violations = scanSvgContentForViolations(payload);
      expect(violations.some((v) => v.startsWith(`${expectedRuleId}:`))).toBe(true);
    });

    it('allows clean static vector markup and standard xmlns namespace URIs', () => {
      const cleanSvg =
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><use href="#local-symbol"/><path d="M0 0 L10 10" fill="none"/></svg>';
      expect(scanSvgContentForViolations(cleanSvg)).toEqual([]);
    });
  });
});
