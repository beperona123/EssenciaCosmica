'use client';
import { useEffect } from 'react';

/**
 * In-page mobile devtools (console/network/elements), for a phone testing a
 * `npm run dev:remote` session with no browser devtools access. `enabled` is decided
 * server-side in `layout.tsx` from `process.env.REMOTE_PREVIEW_MODE` — never read here,
 * so this stays inert unless explicitly passed `true`.
 */
export function RemotePreviewDebugConsole({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;

    let vConsole: { destroy: () => void } | undefined;
    import('vconsole').then(({ default: VConsole }) => {
      vConsole = new VConsole();
    });

    return () => vConsole?.destroy();
  }, [enabled]);

  return null;
}
