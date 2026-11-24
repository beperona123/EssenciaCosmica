/**
 * Bounded wait for a fire-and-forget side effect (a mock-mode e-mail logged through `console.warn`)
 * that the route does not await. Polls `condition`; throws on timeout so the test fails with a clear
 * message instead of a bare assertion on a line that has not landed yet.
 */
export async function waitUntil(
  condition: () => boolean,
  { timeoutMs = 5000, intervalMs = 20, label = 'condition' }: { timeoutMs?: number; intervalMs?: number; label?: string } = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error(`Timed out after ${timeoutMs} ms waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/**
 * Short settle after `waitUntil`, so a duplicate send (a second e-mail) would land before an
 * "exactly one" / "never sent" assertion reads the log.
 */
export async function settle(ms = 100): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
