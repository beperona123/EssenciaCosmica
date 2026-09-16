import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ProductMediaSection } from '../ProductMediaSection';

/**
 * `product-content-completeness`: a client-side, non-blocking completeness
 * indicator on the product edit page's media section — main photo, main gif,
 * and gallery-count status, derived from the already-loaded media list.
 */

function buildMedia(overrides: {
  catalogPhoto?: boolean;
  catalogGif?: boolean;
  carouselCount?: number;
}) {
  const { catalogPhoto = false, catalogGif = false, carouselCount = 0 } = overrides;
  const rows: Array<{ id: string; url: string; mediaType: 'CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO'; displayOrder: number }> = [];
  if (catalogPhoto) rows.push({ id: 'cp', url: 'a.jpg', mediaType: 'CATALOG_PHOTO', displayOrder: 0 });
  if (catalogGif) rows.push({ id: 'cg', url: 'a.gif', mediaType: 'CATALOG_GIF', displayOrder: 0 });
  for (let i = 1; i <= carouselCount; i++) {
    rows.push({ id: `car-${i}`, url: `${i}.jpg`, mediaType: 'CAROUSEL_PHOTO', displayOrder: i });
  }
  return rows;
}

describe('ProductMediaSection — media completeness indicator', () => {
  it('shows an incomplete-state indicator naming what is missing (0 photo / 0 gif / 4 gallery)', () => {
    render(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: false, catalogGif: false, carouselCount: 4 })}
      />,
    );
    expect(screen.getByText(/foto principal/i)).toBeInTheDocument();
    expect(screen.getByText(/gif principal/i)).toBeInTheDocument();
    expect(screen.getByText(/4\s*\/\s*6/)).toBeInTheDocument();
    expect(screen.getByText(/mídia incompleta/i)).toBeInTheDocument();
  });

  it('shows a complete-state indicator for exactly 1 photo / 1 gif / 6 gallery', () => {
    render(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: true, catalogGif: true, carouselCount: 6 })}
      />,
    );
    expect(screen.getByText(/6\s*\/\s*6/)).toBeInTheDocument();
    expect(screen.getByText(/mídia completa/i)).toBeInTheDocument();
    expect(screen.queryByText(/mídia incompleta/i)).not.toBeInTheDocument();
  });

  it('does not disable any save/add/delete action in either state', () => {
    const { rerender } = render(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: false, catalogGif: false, carouselCount: 0 })}
      />,
    );
    expect(screen.getByRole('button', { name: /adicionar mídia/i })).not.toBeDisabled();

    rerender(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: true, catalogGif: true, carouselCount: 6 })}
      />,
    );
    expect(screen.getByRole('button', { name: /adicionar mídia/i })).not.toBeDisabled();
  });
});
