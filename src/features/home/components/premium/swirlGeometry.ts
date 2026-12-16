// Módulo puro separado de FounderSwirlPhoto para permitir testes unitários sem WebGL

type Rect = { left: number; top: number; width: number; height: number };

// Inverso do cover() do shader: converte ponto de tela para UV da imagem (0..1) sob object-fit: cover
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
