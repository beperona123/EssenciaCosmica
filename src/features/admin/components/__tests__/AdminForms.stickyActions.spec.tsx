import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ProductForm } from '../ProductForm';
import { PromotionForm } from '../PromotionForm';
import { BatchForm } from '../BatchForm';
import { PackagingForm } from '../PackagingForm';
import { StoreConfigForm } from '../StoreConfigForm';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

// admin-mobile-detail-and-forms 2.1: every admin form keeps its submit button in the shared
// action bar, so it is reachable on a phone without scrolling to the end of a long form.
describe('admin forms — submit button lives in the sticky action bar', () => {
  it.each([
    ['ProductForm', () => <ProductForm categories={[{ id: 'c1', name: 'Óleo' }]} onSubmit={jest.fn()} submitLabel="Salvar Alterações" />, 'Salvar Alterações'],
    ['PromotionForm', () => <PromotionForm products={[{ id: 'p1', name: 'Óleo' }]} onSubmit={jest.fn()} submitLabel="Salvar promoção" />, 'Salvar promoção'],
    ['BatchForm', () => <BatchForm products={[{ id: 'p1', name: 'Óleo' }]} onSubmit={jest.fn()} submitLabel="Salvar lote" />, 'Salvar lote'],
    ['PackagingForm', () => <PackagingForm onSubmit={jest.fn()} submitLabel="Salvar embalagem" />, 'Salvar embalagem'],
    ['StoreConfigForm', () => <StoreConfigForm onSubmit={jest.fn()} submitLabel="Salvar configurações" />, 'Salvar configurações'],
  ])('%s', (_name, renderForm, label) => {
    render(renderForm());
    const submit = screen.getByRole('button', { name: label });
    expect(submit).toHaveAttribute('type', 'submit');
    expect(submit.closest('[data-testid="admin-form-actions"]')).not.toBeNull();
  });
});
