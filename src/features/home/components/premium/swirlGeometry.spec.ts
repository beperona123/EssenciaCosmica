import { clientToImageUv } from './swirlGeometry';

// A 1116x2000 portrait (aspect 0.558), like the founder photos.
const PORTRAIT = 1116 / 2000;

describe('clientToImageUv', () => {
  it('maps a frame as tall as the image one to one', () => {
    const rect = { left: 10, top: 20, width: 558, height: 1000 };
    expect(clientToImageUv(10 + 279, 20 + 500, rect, PORTRAIT, [0.5, 0.32])).toEqual([0.5, 0.5]);
  });

  it('crops the top and bottom of a wider frame around the object-position', () => {
    // A 4:5 frame shows 0.698 of the image height; at position y=0.32 the crop starts at 0.0966.
    const rect = { left: 0, top: 0, width: 400, height: 500 };
    const [, top] = clientToImageUv(200, 0, rect, PORTRAIT, [0.5, 0.32]);
    const [, bottom] = clientToImageUv(200, 500, rect, PORTRAIT, [0.5, 0.32]);
    expect(top).toBeCloseTo(0.0966, 3);
    expect(bottom).toBeCloseTo(0.0966 + 0.6975, 3);
  });

  it('crops the sides of a narrower frame around the object-position', () => {
    // A 1:4 frame shows 0.448 of the image width, centred at x=0.5.
    const rect = { left: 0, top: 0, width: 100, height: 400 };
    const [left] = clientToImageUv(0, 0, rect, PORTRAIT, [0.5, 0.32]);
    const [right] = clientToImageUv(100, 0, rect, PORTRAIT, [0.5, 0.32]);
    expect(left).toBeCloseTo(0.276, 3);
    expect(right).toBeCloseTo(0.724, 3);
  });
});
