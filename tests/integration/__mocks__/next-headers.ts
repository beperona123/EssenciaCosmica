// cookies() and headers() require a real Next.js request context
// ("Invariant: cookies() expects to have requestAsyncStorage" otherwise) that
// invoking a route handler directly, as these integration tests do, doesn't provide.
// Mapped in place of next/headers via jest.integration.config.ts moduleNameMapper.

class MockCookieStore {
  private map = new Map<string, string>();
  public setCalls: Array<[string, string, unknown]> = [];

  get(name: string): { name: string; value: string } | undefined {
    const val = this.map.get(name);
    return val !== undefined ? { name, value: val } : undefined;
  }

  set(name: string, value: string, options?: unknown): void {
    this.map.set(name, value);
    this.setCalls.push([name, value, options]);
  }

  delete(options: { name: string } | string): void {
    const name = typeof options === 'string' ? options : options.name;
    this.map.delete(name);
  }

  clear(): void {
    this.map.clear();
    this.setCalls = [];
  }
}

export const __mockCookieStore = new MockCookieStore();

export async function cookies(): Promise<MockCookieStore> {
  return __mockCookieStore;
}

export async function headers(): Promise<Headers> {
  return new Headers();
}
