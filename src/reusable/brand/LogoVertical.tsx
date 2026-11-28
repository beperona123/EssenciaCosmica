import { brandMark, type BrandMarkProps } from "./BrandMark";

export type LogoVerticalProps = BrandMarkProps;

/** The vertical brand logo, painted in the text color (see BrandMark). */
export const LogoVertical = brandMark({ src: "/brand/logo_vertical_essencia_cosmica.svg", aspectRatio: 582.17 / 928.92 });
