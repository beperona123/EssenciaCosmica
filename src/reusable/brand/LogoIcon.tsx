import { brandMark, type BrandMarkProps } from "./BrandMark";

export type LogoIconProps = BrandMarkProps;

export const LOGO_ICON_SRC = "/brand/icone_essencia_cosmica_logo.svg";

/** The brand icon, painted in the text color (see BrandMark). */
export const LogoIcon = brandMark({ src: LOGO_ICON_SRC, aspectRatio: 30.22 / 30.2 });
