import { getImageProps } from "next/image";

const ALT = "Essência Cósmica Desejo";

// Usa <picture> único para o celular nunca baixar a foto desktop (dois <Image priority> ocultos por CSS baixavam ambas)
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
