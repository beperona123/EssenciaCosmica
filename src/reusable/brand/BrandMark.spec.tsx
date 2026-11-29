import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { LogoIcon } from './LogoIcon';
import { LogoVertical } from './LogoVertical';

// The logos are masks of their /public SVG painted in the text color, not inline SVG markup.
describe('brand logos', () => {
  it('paint the public SVG in the current color, with no inline SVG in the page', () => {
    const { container } = render(<LogoIcon className="w-16 h-16" />);

    expect(container.querySelector('svg')).toBeNull();
    const shape = container.querySelector('.bg-current') as HTMLElement;
    expect(shape.style.maskImage).toContain('/brand/icone_essencia_cosmica_logo.svg');
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('is announced when the caller names it', () => {
    render(<LogoVertical role="img" aria-label="Essência Cósmica" />);

    expect(screen.getByRole('img', { name: 'Essência Cósmica' })).toBeInTheDocument();
  });
});
