/** Pure geometry for FounderSwirlPhoto, kept apart so it can be tested without WebGL. */

type Rect = { left: number; top: number; width: number; height: number };

/**
 * Client point -> image UV (0..1, top-left origin) for an image drawn like CSS
 * `object-fit: cover` with `object-position` `position`: the inverse of the shader's `cover()`.
 */
export function clientToImageUv(
  clientX: number,
  clientY: number,
  rect: Rect,
  imageAspect: number,
  position: [number, number],
): [number, number] {
  const ux = (clientX - rect.left) / rect.width;
  const uy = (clientY - rect.top) / rect.height;
  const frameAspect = rect.width / rect.height;
  if (frameAspect > imageAspect) {
    const range = imageAspect / frameAspect;
    return [ux, uy * range + (1 - range) * position[1]];
  }
  const range = frameAspect / imageAspect;
  return [ux * range + (1 - range) * position[0], uy];
}
