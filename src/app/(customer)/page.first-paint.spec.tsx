import React from 'react';

jest.mock('@/features/home/components/HeroSection', () => ({ HeroSection: () => null }));
jest.mock('@/features/home/components/DifferentialsSection', () => ({ DifferentialsSection: () => null }));
jest.mock('@/features/home/components/FoundersSection', () => ({ FoundersSection: () => null }));
jest.mock('@/features/home/components/FaqSection', () => ({ FaqSection: () => null }));
jest.mock('@/features/home/components/HeroFeaturedCta', () => ({
  HeroFeaturedCta: () => null,
  HeroCtaPlaceholder: () => null,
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
