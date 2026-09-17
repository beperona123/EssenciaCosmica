import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { AdminSidebar } from '../AdminSidebar';

describe('AdminSidebar', () => {
  it('renders a "Notas Fiscais" nav entry linking to /admin/nfe', () => {
    render(<AdminSidebar />);

    const link = screen.getByRole('link', { name: /notas fiscais/i });
    expect(link).toHaveAttribute('href', '/admin/nfe');
  });
});
