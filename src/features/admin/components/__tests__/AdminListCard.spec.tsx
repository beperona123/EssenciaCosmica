import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { AdminListCard } from '../AdminListCard';

describe('<AdminListCard />', () => {
  it('renders the title and key fields inside one link to the item', () => {
    render(
      <AdminListCard
        href="/admin/orders/ord-1"
        title="ord-1"
        badge={<span>Pago</span>}
        fields={[
          { label: 'Cliente', value: 'Cliente Um' },
          { label: 'Total', value: 'R$ 10,00' },
        ]}
      />,
    );

    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/admin/orders/ord-1');
    expect(link).toHaveTextContent('ord-1');
    expect(link).toHaveTextContent('Cliente Um');
    expect(link).toHaveTextContent('R$ 10,00');
    expect(link).toHaveTextContent('Pago');
  });

  it('keeps actions and leading controls outside the link so nothing interactive is nested', () => {
    const onDelete = jest.fn();
    const onSelect = jest.fn();
    render(
      <AdminListCard
        href="/admin/products/p-1"
        title="Produto"
        leading={<input type="checkbox" aria-label="Selecionar" onChange={onSelect} />}
        actions={<button onClick={onDelete}>Excluir</button>}
      />,
    );

    const link = screen.getByRole('link');
    expect(link.querySelector('button, input, select, textarea, a')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('renders a plain card without a link when there is no href, with its actions reachable', () => {
    render(<AdminListCard title="Categoria" actions={<button>Editar</button>} />);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
  });
});
