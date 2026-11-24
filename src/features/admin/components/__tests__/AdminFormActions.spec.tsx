import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { AdminFormActions } from '../AdminFormActions';

describe('<AdminFormActions />', () => {
  it('pins its actions to the bottom of the screen below md and leaves them in the flow from md', () => {
    render(
      <AdminFormActions>
        <button type="submit">Salvar</button>
      </AdminFormActions>,
    );

    const bar = screen.getByTestId('admin-form-actions');
    expect(bar).toContainElement(screen.getByRole('button', { name: 'Salvar' }));
    expect(bar).toHaveClass('fixed', 'inset-x-0', 'bottom-0', 'md:static');
  });

  it('keeps a spacer in the flow below md so the bar never covers the last field', () => {
    const { container } = render(
      <AdminFormActions>
        <button type="submit">Salvar</button>
      </AdminFormActions>,
    );

    const spacer = container.querySelector('[data-testid="admin-form-actions-spacer"]');
    expect(spacer).toHaveAttribute('aria-hidden', 'true');
    expect(spacer).toHaveClass('md:hidden');
    // Taller than the bar itself (44px button + padding), so the field above stays reachable.
    expect(spacer).toHaveClass('h-24');
  });

  it('sits under the mobile drawer and dialogs (z-50 and above) but over the page content', () => {
    render(
      <AdminFormActions>
        <button type="submit">Salvar</button>
      </AdminFormActions>,
    );
    expect(screen.getByTestId('admin-form-actions')).toHaveClass('z-20');
  });
});
