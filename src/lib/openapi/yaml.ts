/**
 * Deterministic YAML serializer for OpenAPI documents.
 * Produces stable, human-readable YAML without external runtime dependencies.
 */

const PLAIN_SAFE_RE = /^[A-Za-z0-9_./:@-]+$/;
const RESERVED_YAML_WORDS = new Set([
  'true',
  'false',
  'yes',
  'no',
  'on',
  'off',
  'null',
  '~',
  'y',
  'n',
]);

function formatScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  const str = String(value);
  if (str.length === 0) return '""';
  if (
    PLAIN_SAFE_RE.test(str) &&
    !RESERVED_YAML_WORDS.has(str.toLowerCase()) &&
    !/^[0-9+-]/.test(str) &&
    !str.startsWith('@') &&
    !str.startsWith(':') &&
    !str.includes(': ')
  ) {
    return str;
  }
  return JSON.stringify(str);
}

function serializeNode(value: unknown, indent: number): string {
  const pad = ' '.repeat(indent);

  if (value === null || value === undefined || typeof value !== 'object') {
    return formatScalar(value);
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          if (Array.isArray(item) && item.length === 0) {
            return `${pad}- []`;
          }
          if (!Array.isArray(item) && Object.keys(item).length === 0) {
            return `${pad}- {}`;
          }
          const nested = serializeNode(item, indent + 2);
          const firstLinePrefix = `${pad}- `;
          return `${firstLinePrefix}${nested.slice(indent + 2)}`;
        }
        return `${pad}- ${formatScalar(item)}`;
      })
      .join('\n');
  }

  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (entries.length === 0) return '{}';

  return entries
    .map(([key, val]) => {
      const formattedKey = formatScalar(key);
      if (val !== null && typeof val === 'object') {
        if (Array.isArray(val) && val.length === 0) {
          return `${pad}${formattedKey}: []`;
        }
        if (!Array.isArray(val) && Object.keys(val).length === 0) {
          return `${pad}${formattedKey}: {}`;
        }
        return `${pad}${formattedKey}:\n${serializeNode(val, indent + 2)}`;
      }
      return `${pad}${formattedKey}: ${formatScalar(val)}`;
    })
    .join('\n');
}

export function toYaml(document: Record<string, unknown>): string {
  return `${serializeNode(document, 0)}\n`;
}
