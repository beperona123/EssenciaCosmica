import { fontFamilyValue, googleFontUrl } from './designFonts';

describe('design fonts', () => {
  it('needs no Google Fonts stylesheet for the default fonts, which ship with the app', () => {
    expect(googleFontUrl(['Cinzel Decorative', 'Geist', 'Geist'])).toBeNull();
  });

  it('requests only the fonts the app does not ship, once each', () => {
    const url = googleFontUrl(['Cinzel Decorative', 'Playfair Display', 'Playfair Display']);
    expect(url).toBe('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@300;400;500;700&display=swap');
  });

  it('points a shipped font at its next/font variable and any other at its family name', () => {
    expect(fontFamilyValue('Cinzel Decorative', 'serif')).toBe('var(--font-cinzel-decorative), serif');
    expect(fontFamilyValue('Playfair Display', 'serif')).toBe('"Playfair Display", serif');
  });

  it('never treats Object.prototype keys like constructor as shipped fonts', () => {
    expect(fontFamilyValue('constructor', 'serif')).toBe('"constructor", serif');
    expect(googleFontUrl(['constructor'])).toBe(
      'https://fonts.googleapis.com/css2?family=constructor:wght@300;400;500;700&display=swap',
    );
  });
});
