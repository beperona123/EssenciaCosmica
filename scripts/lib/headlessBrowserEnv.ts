/**
 * The environment a headless browser may inherit.
 *
 * A headless Chromium never needs a display server, but it still opens the one
 * named by `DISPLAY` while bringing its compositor up. The devcontainer sets
 * `DISPLAY=:2` to the Dev Containers X11 forward; when nothing real sits behind
 * that socket it accepts the connection and never answers the X11 handshake, so
 * Chromium blocks, `requestAnimationFrame` never fires and every page stays
 * hidden behind its `<Suspense>` boundary (docs/setup.md, 2026-11-13 and
 * 2026-11-18). A refused or absent display fails fast and is harmless, so the
 * fix is to not hand a display to the browser at all.
 */
const DISPLAY_VARIABLES = ['DISPLAY', 'WAYLAND_DISPLAY'] as const;

export function headlessBrowserEnv(
  env: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const copy = { ...env };
  for (const name of DISPLAY_VARIABLES) delete copy[name];
  return copy;
}
