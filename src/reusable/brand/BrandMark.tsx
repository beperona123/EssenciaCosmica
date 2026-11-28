import type { CSSProperties, HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface BrandMarkProps extends HTMLAttributes<HTMLSpanElement> {
  className?: string;
}

interface BrandMarkSource {
  /** The `/public` SVG with the same paths the logo had inline. */
  src: string;
  /** viewBox width / height, so `h-auto` keeps the logo's proportions. */
  aspectRatio: number;
}

/**
 * A brand logo painted with the text color (`currentColor`, as the inline SVG was) through a CSS
 * mask of its `/public` SVG. The inline SVGs were 10-20 KB each and sat in every page's HTML and
 * RSC payload, which pushed the home's above-the-fold content past React's inline size budget into
 * a streamed segment. The outer span keeps `className` (filters such as `drop-shadow` apply to the
 * masked result); the inner span is the masked shape.
 */
export function brandMark({ src, aspectRatio }: BrandMarkSource) {
  const maskStyle: CSSProperties = {
    maskImage: `url(${src})`,
    WebkitMaskImage: `url(${src})`,
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
    maskPosition: "center",
    WebkitMaskPosition: "center",
    maskSize: "contain",
    WebkitMaskSize: "contain",
  };

  return function BrandMark({ className = "", style, ...props }: BrandMarkProps) {
    return (
      <span
        // Decorative unless the caller names it (`role="img"` + `aria-label`).
        aria-hidden={props["aria-label"] ? undefined : true}
        {...props}
        className={cn("inline-block shrink-0", className)}
        style={{ aspectRatio, ...style }}
      >
        <span className="block h-full w-full bg-current" style={maskStyle} />
      </span>
    );
  };
}
