import { getImageProps } from "next/image";

const ALT = "Essência Cósmica Desejo";

/**
 * The hero photo as one art-directed `<picture>`: the browser picks the desktop or
 * the mobile photo by viewport, so a phone never downloads the desktop one (two
 * `priority` <Image>s hidden by CSS used to fetch both).
 */
export function HeroPhoto() {
  const common = { alt: ALT, fill: true, sizes: "100vw" } as const;
  const {
    props: { srcSet: desktopSrcSet, ...desktopProps },
  } = getImageProps({ ...common, src: "/images/hero_desejo_desktop.webp" });
  const {
    props: { srcSet: mobileSrcSet, ...imgProps },
  } = getImageProps({ ...common, src: "/images/hero_desejo_mobile.webp", loading: "eager" });

  return (
    <picture>
      <source media="(min-width: 768px)" srcSet={desktopSrcSet ?? desktopProps.src} sizes="100vw" />
      <img
        {...imgProps}
        srcSet={mobileSrcSet}
        alt={ALT}
        fetchPriority="high"
        className="object-cover object-bottom"
      />
    </picture>
  );
}
