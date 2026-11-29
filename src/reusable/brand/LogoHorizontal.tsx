import { brandMark, type BrandMarkProps } from "./BrandMark";

export type LogoHorizontalProps = BrandMarkProps;

/** The horizontal brand logo, painted in the text color (see BrandMark). */
export const LogoHorizontal = brandMark({ src: "/brand/logo_essencia_cosmica_horizontal.svg", aspectRatio: 1742.91 / 538.61 });
