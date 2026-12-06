import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AfterLoadGrain } from "./AfterLoadGrain";
import "./premium.css";

/**
 * Premium home motion, all CSS (premium.css) and server-rendered: no framer-motion, no hydration
 * needed, nothing in the first-load JS (storefront-home-startup-js). Scroll reveals use
 * scroll-driven animations (`animation-timeline: view()`); a browser without them, or a visitor
 * with reduced motion, simply sees the content in place.
 */

/** One entrance per container: fade + a short rise as it enters the viewport. */
export function Reveal({ children, className, y = 18, delay }: { children: ReactNode; className?: string; delay?: number; y?: number }) {
  return (
    <div
      className={cn("ec-reveal", className)}
      style={{ "--rise": `${y}px`, ...(delay !== undefined && { "--d": `${delay}s` }) } as CSSProperties}
    >
      {children}
    </div>
  );
}

/**
 * A framed image that settles as it scrolls in: the picture eases from a slight zoom to rest. The
 * frame itself is whole from the first pixel (no clip-path opening), so the visitor always sees
 * an image is there. `overflow-clip`, not `overflow-hidden`: a hidden box is a scroll container,
 * and a `view()` timeline inside it would track that box (which never scrolls) instead of the page.
 * `hidden` stays only as the fallback for browsers without `clip` (they lack view() timelines too).
 */
export function ImageReveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("ec-image-reveal relative overflow-hidden supports-[overflow:clip]:overflow-clip", className)}>
      <div className="ec-image-reveal-inner absolute inset-0">{children}</div>
    </div>
  );
}

/** A display line that rises out of its own mask (CSS, plays before hydration). */
export function MaskLine({ children, delay }: { children: ReactNode; delay: number }) {
  return (
    <span className="block overflow-hidden pb-[0.08em] -mb-[0.08em]">
      <span className="ec-line" style={{ "--d": `${delay}ms` } as CSSProperties}>
        {children}
      </span>
    </span>
  );
}

/** Film grain over dark sections: decoration, fetched only after the page load (never before LCP). */
export function Grain() {
  return <AfterLoadGrain />;
}

/** Delay for the CSS entrance classes (`ec-rise`, `ec-fade`). */
export const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;
