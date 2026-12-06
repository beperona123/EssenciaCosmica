import React from 'react';

// Premium home components (replace the old HeroSection-based home).
jest.mock('@/features/home/components/premium/HeroRitual', () => ({ HeroRitual: () => null }));
jest.mock('@/features/home/components/premium/HomeFeatured', () => ({
  HeroRitualCta: () => null,
  HeroRitualCtaPlaceholder: () => null,
  HomeBelowFold: () => null,
}));

jest.mock('next/server', () => ({ connection: async () => undefined }));
jest.mock('@/services/products/featured-product.service', () => ({ getFeaturedProduct: async () => null }));

import Home from './page';

// home-hero "The hero is visible in the first paint": with cacheComponents the page is part of the
// prerendered static shell only if it does not wait for request data itself.
describe('Home page', () => {
  it('renders without waiting for request data', () => {
    const element = Home() as unknown;

    expect(element).not.toBeInstanceOf(Promise);
    expect(React.isValidElement(element)).toBe(true);
  });
});
