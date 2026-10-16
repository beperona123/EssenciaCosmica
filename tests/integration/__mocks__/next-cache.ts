// revalidatePath requires a real Next.js request context ("Invariant: static
// generation store missing" otherwise) that invoking a route handler
// directly, as these integration tests do, doesn't provide. Mapped in place
// of next/cache via jest.integration.config.ts moduleNameMapper.

export function revalidatePath(_path: string, _type?: 'layout' | 'page'): void {}
export function revalidateTag(_tag: string, _options?: { expire?: number }): void {}
export function cacheLife(_profile: string): void {}
export function cacheTag(..._tags: string[]): void {}
