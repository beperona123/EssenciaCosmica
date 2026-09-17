import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { NewTabLink } from './NewTabLink';

describe('<NewTabLink />', () => {
  it('renders an anchor to the given href, opening in a new tab without altering the current page', () => {
    render(<NewTabLink href="/admin/packaging/new">criar nova opção de embalagem</NewTabLink>);

    const link = screen.getByRole('link', { name: 'criar nova opção de embalagem' });
    expect(link).toHaveAttribute('href', '/admin/packaging/new');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(link).toHaveAttribute('rel', expect.stringContaining('noreferrer'));
  });

  it('accepts a className for layout without dropping the new-tab attributes', () => {
    render(
      <NewTabLink href="/admin/packaging/new" className="text-sm underline">
        criar nova opção de embalagem
      </NewTabLink>,
    );

    const link = screen.getByRole('link', { name: 'criar nova opção de embalagem' });
    expect(link).toHaveClass('text-sm', 'underline');
    expect(link).toHaveAttribute('target', '_blank');
  });
});
