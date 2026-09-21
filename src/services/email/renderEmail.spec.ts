import { renderTemplate } from './renderEmail';

describe('renderTemplate', () => {
  it('substitutes a single token', () => {
    expect(renderTemplate('Hello {{name}}', { name: 'Ana' })).toBe('Hello Ana');
  });

  it('substitutes multiple distinct tokens', () => {
    expect(renderTemplate('{{a}} + {{b}} = {{c}}', { a: '1', b: '2', c: '3' })).toBe('1 + 2 = 3');
  });

  it('substitutes repeated occurrences of the same token', () => {
    expect(renderTemplate('{{code}}-{{code}}', { code: '42' })).toBe('42-42');
  });

  it('HTML-escapes substituted values by default', () => {
    expect(renderTemplate('Hi {{name}}', { name: '<script>alert(1)</script>' })).toBe(
      'Hi &lt;script&gt;alert(1)&lt;/script&gt;',
    );
  });

  it('does not escape values whose key is listed in opts.raw', () => {
    const html = '<p>bold</p>';
    expect(renderTemplate('{{content}}', { content: html }, { raw: ['content'] })).toBe(html);
  });

  it('still escapes other keys not listed in opts.raw', () => {
    const result = renderTemplate('{{content}} {{name}}', {
      content: '<b>x</b>',
      name: '<b>y</b>',
    }, { raw: ['content'] });
    expect(result).toBe('<b>x</b> &lt;b&gt;y&lt;/b&gt;');
  });

  it('throws when a token is left unresolved', () => {
    expect(() => renderTemplate('Hello {{name}}', {})).toThrow(/name/);
  });

  it('throws when only some tokens are provided', () => {
    expect(() => renderTemplate('{{a}} {{b}}', { a: '1' })).toThrow(/b/);
  });
});
