import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, fireEvent } from '@testing-library/react';
import { ActiveCategoryGuard } from '../ActiveCategoryGuard';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

/**
 * admin-products spec, "Product management requires at least one active
 * category": the products screens gate the create/edit form on at least one
 * active `Category` existing.
 */
describe('ActiveCategoryGuard', () => {
  beforeEach(() => jest.clearAllMocks());

  it('fetches the active categories from the categories API', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: [{ id: 'cat-1', name: 'Óleo' }] } });

    render(<ActiveCategoryGuard>{() => <div>conteúdo</div>}</ActiveCategoryGuard>);

    await screen.findByText('conteúdo');
    expect(mockedAxios.get).toHaveBeenCalledWith('/api/admin/categories', { params: { active: true } });
  });

  it('renders its children with the fetched categories when at least one is active', async () => {
    const categories = [
      { id: 'cat-1', name: 'Óleo' },
      { id: 'cat-2', name: 'Blend' },
    ];
    mockedAxios.get.mockResolvedValue({ data: { data: categories } });

    render(
      <ActiveCategoryGuard>
        {(received) => <div data-testid="form">{received.map((c) => c.name).join(',')}</div>}
      </ActiveCategoryGuard>,
    );

    expect(await screen.findByTestId('form')).toHaveTextContent('Óleo,Blend');
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
  });

  it('shows the explanatory modal instead of the form when no category is active', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: [] } });

    render(<ActiveCategoryGuard>{() => <div data-testid="form">form</div>}</ActiveCategoryGuard>);

    const modal = await screen.findByTestId('feedback-modal');
    expect(modal).toHaveTextContent(/ao menos uma categoria/i);
    expect(screen.queryByTestId('form')).not.toBeInTheDocument();
  });

  it('links from the modal to the categories screen', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: [] } });

    render(<ActiveCategoryGuard>{() => <div>form</div>}</ActiveCategoryGuard>);

    fireEvent.click(await screen.findByRole('button', { name: /ir para categorias/i }));
    expect(mockPush).toHaveBeenCalledWith('/admin/categories');
  });

  it('shows a retryable error instead of the modal when the fetch fails', async () => {
    mockedAxios.get.mockRejectedValueOnce(new Error('boom'));
    mockedAxios.get.mockResolvedValueOnce({ data: { data: [{ id: 'cat-1', name: 'Óleo' }] } });

    render(<ActiveCategoryGuard>{() => <div data-testid="form">form</div>}</ActiveCategoryGuard>);

    fireEvent.click(await screen.findByRole('button', { name: /tentar novamente/i }));
    expect(await screen.findByTestId('form')).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
  });
});
