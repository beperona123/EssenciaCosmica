export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderTemplate(
  template: string,
  vars: Record<string, string>,
  opts?: { raw?: string[] },
): string {
  const rawKeys = new Set(opts?.raw ?? []);

  const rendered = template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (!(key in vars)) return match;
    const value = vars[key];
    return rawKeys.has(key) ? value : escapeHtml(value);
  });

  const unresolved = rendered.match(/\{\{(\w+)\}\}/);
  if (unresolved) {
    throw new Error(`Unresolved template token: ${unresolved[0]}`);
  }

  return rendered;
}
