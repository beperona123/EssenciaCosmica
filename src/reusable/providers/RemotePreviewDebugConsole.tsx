'use client';
import { useEffect } from 'react';
import { appToast } from '@/lib/toast';

/**
 * In-page mobile devtools (console/network/elements), for a phone testing a
 * `npm run dev:remote` session with no browser devtools access. `enabled` is decided
 * server-side in `layout.tsx` from `process.env.REMOTE_PREVIEW_MODE` — never read here,
 * so this stays inert unless explicitly passed `true`.
 *
 * A load/init failure here is surfaced via `appToast` rather than just `console.error`:
 * this component exists precisely because a phone visitor has no other way to see the
 * console, so a silently swallowed failure here would be undiagnosable on-device.
 */
export function RemotePreviewDebugConsole({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;

    let vConsole: { destroy: () => void } | undefined;
    import('vconsole')
      .then(({ default: VConsole }) => {
        vConsole = new VConsole();
      })
      .catch((err: unknown) => {
        console.error('[remote-preview] Failed to load debug console (vConsole):', err);
        appToast.error('Falha ao carregar o console de depuração.');
      });

    return () => vConsole?.destroy();
  }, [enabled]);

  return null;
}
