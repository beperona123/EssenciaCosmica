'use client';

import { useEffect, useState, type ComponentType } from 'react';
import { onAfterLoad } from '@/lib/afterLoad';

export type DeferredComponent<P> = ComponentType<P> & {
  /**
   * Starts the load now (for example, on the first touch of the cart icon); later mounts show at once.
   * Never rejects: a failed load is reported, and retried, by the mount that needs the component.
   */
  preload(): Promise<void>;
};

export interface DeferOptions<P> {
  /** Load right away, without waiting for the page load (for example, the cart opened early). */
  now?: (props: P) => boolean;
}

/**
 * perf-home-startup-js: wraps a client component whose code is not needed for the first screen
 * (cart drawer, reservation host, prelaunch strip). Its module is fetched once the page has loaded
 * and gone idle, so it competes neither with the LCP image nor with hydration; until then the
 * wrapper renders nothing. Every instance shares one load; a failed load is reported (Sentry sees
 * it through `window.reportError`) and retried by the next mount. `preload()` starts the load early.
 */
export function deferUntilAfterLoad<P extends object>(
  load: () => Promise<ComponentType<P>>,
  options: DeferOptions<P> = {},
): DeferredComponent<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;

  const start = (): Promise<ComponentType<P>> => {
    pending ??= load().then(
      (component) => (loaded = component),
      (err: unknown) => {
        pending = null;
        throw err;
      },
    );
    return pending;
  };

  function Deferred(props: P) {
    const [Component, setComponent] = useState<ComponentType<P> | null>(() => loaded);
    const needsNow = options.now?.(props) ?? false;

    useEffect(() => {
      if (Component) return;
      let alive = true;
      const show = () => {
        start().then(
          (component) => {
            if (alive) setComponent(() => component);
          },
          (err: unknown) => {
            if (!alive) return;
            if (typeof window.reportError === 'function') window.reportError(err);
            else console.error(err);
          },
        );
      };
      if (needsNow) {
        show();
        return () => {
          alive = false;
        };
      }
      const cancel = onAfterLoad(show);
      return () => {
        alive = false;
        cancel();
      };
    }, [Component, needsNow]);

    return Component ? <Component {...props} /> : null;
  }

  return Object.assign(Deferred, {
    preload: () => start().then(
      () => undefined,
      () => undefined,
    ),
  });
}
