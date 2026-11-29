import React from 'react';
import { render } from '@testing-library/react';
import { getImageProps } from 'next/image';
import { HeroPhoto } from './HeroPhoto';

jest.mock('next/image', () => {
  const actual = jest.requireActual<typeof import('next/image')>('next/image');
  return {
    ...actual,
    getImageProps: jest.fn(actual.getImageProps),
  };
});

const mockedGetImageProps = jest.mocked(getImageProps);
const actualGetImageProps = jest.requireActual<typeof import('next/image')>('next/image').getImageProps;

describe('HeroPhoto', () => {
  afterEach(() => {
    mockedGetImageProps.mockImplementation(actualGetImageProps);
  });

  it('is one image whose desktop photo only applies from the md breakpoint, so a phone fetches only its own', () => {
    const { container } = render(<HeroPhoto />);

    expect(container.querySelectorAll('img')).toHaveLength(1);
    const desktop = container.querySelector('source[media="(min-width: 768px)"]');
    expect(desktop?.getAttribute('srcset')).toContain('hero_desejo_desktop');
    expect(container.querySelector('img')?.getAttribute('srcset')).toContain('hero_desejo_mobile');
    expect(container.querySelector('img')?.getAttribute('fetchpriority')).toBe('high');
  });

  it('falls back to desktopProps.src on the desktop <source> when unoptimized mode omits srcSet', () => {
    mockedGetImageProps.mockImplementation((props) => actualGetImageProps({ ...props, unoptimized: true }));

    const { container } = render(<HeroPhoto />);

    const desktop = container.querySelector('source[media="(min-width: 768px)"]');
    expect(desktop?.getAttribute('srcset')).toBe('/images/hero_desejo_desktop.webp');
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/images/hero_desejo_mobile.webp');
  });
});
