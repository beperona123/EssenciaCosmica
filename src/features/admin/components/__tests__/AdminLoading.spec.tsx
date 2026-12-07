import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import OrderDetailLoading from '@/app/admin/(dashboard)/orders/[id]/loading';
import ProductDetailLoading from '@/app/admin/(dashboard)/products/[id]/loading';
import NewProductLoading from '@/app/admin/(dashboard)/products/new/loading';

// admin-layout-legibility AD2: slow admin leaf routes show a loading state matching their layout.
describe('admin loading states', () => {
  it.each([
    ['order detail', OrderDetailLoading, 'Carregando pedido'],
    ['product detail', ProductDetailLoading, 'Carregando produto'],
    ['new product', NewProductLoading, 'Carregando…'],
  ])('the %s renders an announced loading status', (_label, Loading, expectedText) => {
    render(<Loading />);
    expect(screen.getByRole('status')).toHaveTextContent(expectedText);
  });
});
