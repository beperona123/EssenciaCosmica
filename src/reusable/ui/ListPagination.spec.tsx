import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPagination } from './ListPagination';

// Radix Select needs these in jsdom.
beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn();
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
});

describe('<ListPagination />', () => {
  it('draws dark text and borders, never the near-white on-surface colour or dimmed text (list-pagination "Pagination controls are legible")', () => {
    const { container } = render(
      <ListPagination page={2} totalPages={3} limit={20} onPageChange={jest.fn()} onLimitChange={jest.fn()} />
    );
    const html = container.innerHTML;
    expect(html).not.toContain('text-on-surface');
    // Text is never dimmed (disabled controls are exempt from contrast, WCAG 1.4.3).
    for (const el of container.querySelectorAll('span, label, input')) {
      expect(el.className).not.toMatch(/(^|\s)opacity-\d+/);
      expect(el.className).not.toMatch(/(^|\s)text-umber\/\d+/);
    }
    expect(html).not.toContain('border-outline');
    expect(screen.getByRole('button', { name: 'Próxima' }).className).toContain('border-umber');
  });

  it('disables Anterior on page 1 and Próxima on the last page', () => {
    const { rerender } = render(
      <ListPagination page={1} totalPages={3} limit={20} onPageChange={jest.fn()} onLimitChange={jest.fn()} />
    );
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Próxima' })).not.toBeDisabled();

    rerender(
      <ListPagination page={3} totalPages={3} limit={20} onPageChange={jest.fn()} onLimitChange={jest.fn()} />
    );
    expect(screen.getByRole('button', { name: 'Anterior' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
  });

  it('calls onPageChange with page - 1 / page + 1 on Anterior/Próxima', () => {
    const onPageChange = jest.fn();
    render(
      <ListPagination page={2} totalPages={5} limit={20} onPageChange={onPageChange} onLimitChange={jest.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(onPageChange).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it('jumps to a typed page on Enter, clamped to [1, totalPages]', () => {
    const onPageChange = jest.fn();
    render(
      <ListPagination page={1} totalPages={5} limit={20} onPageChange={onPageChange} onLimitChange={jest.fn()} />
    );
    const jumpInput = screen.getByLabelText('Ir para a página');

    fireEvent.change(jumpInput, { target: { value: '4' } });
    fireEvent.keyDown(jumpInput, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(4);

    fireEvent.change(jumpInput, { target: { value: '999' } });
    fireEvent.keyDown(jumpInput, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(5);

    fireEvent.change(jumpInput, { target: { value: '0' } });
    fireEvent.keyDown(jumpInput, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it('jumps to a typed page on clicking Ir', () => {
    const onPageChange = jest.fn();
    render(
      <ListPagination page={1} totalPages={5} limit={20} onPageChange={onPageChange} onLimitChange={jest.fn()} />
    );
    fireEvent.change(screen.getByLabelText('Ir para a página'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ir' }));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  it('calls onLimitChange when a new page size is chosen', async () => {
    const user = userEvent.setup();
    const onLimitChange = jest.fn();
    render(
      <ListPagination page={1} totalPages={5} limit={20} onPageChange={jest.fn()} onLimitChange={onLimitChange} />
    );

    await user.click(screen.getByLabelText('Itens por página'));
    await user.click(await screen.findByRole('option', { name: '50' }));

    expect(onLimitChange).toHaveBeenCalledWith(50);
  });

  // admin-mobile-shell-and-lists Task 2.2: compact mobile layout with zero horizontal overflow.
  it('stacks controls compactly across full width on mobile without overflowing', () => {
    const { container } = render(
      <ListPagination page={2} totalPages={5} limit={20} onPageChange={jest.fn()} onLimitChange={jest.fn()} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('w-full');
    expect(root.className).toContain('sm:w-auto');
  });
});
