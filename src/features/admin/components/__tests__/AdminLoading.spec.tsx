import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import DashboardLoading from '@/app/admin/(dashboard)/loading';
import NewProductLoading from '@/app/admin/(dashboard)/products/new/loading';

// admin-layout-legibility AD2: slow admin routes show a loading state.
describe('admin loading states', () => {
  it.each([
    ['dashboard segment', DashboardLoading],
    ['new product', NewProductLoading],
  ])('the %s renders an announced loading status', (_label, Loading) => {
    render(<Loading />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
  });
});
