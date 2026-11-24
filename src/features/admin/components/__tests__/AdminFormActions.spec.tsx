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

  it('renders nothing but the bar: the room under the page is reserved by the admin sheet, not a spacer', () => {
    const { container } = render(
      <AdminFormActions>
        <button type="submit">Salvar</button>
      </AdminFormActions>,
    );

    expect(container.children).toHaveLength(1);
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
