import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Link from 'next/link';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { Typography } from '@/reusable/ui/typography';
import { AdminTable } from '../AdminTable';

interface SampleRow {
  id: string;
  name: string;
  status: string;
}

const sampleData: SampleRow[] = [
  { id: 'ord-1', name: 'Cliente Um', status: 'Pago' },
  { id: 'ord-2', name: 'Cliente Dois', status: 'Pendente' },
];

function setViewportMobile(isMobile: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: jest.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 767px)' ? isMobile : false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
}

describe('<AdminTable />', () => {
  afterEach(() => {
    setViewportMobile(false);
  });

  it('renders the desktop table rows when viewport is md or wider', () => {
    setViewportMobile(false);

    render(
      <AdminTable<SampleRow>
        columns={['Código', 'Cliente', 'Status']}
        data={sampleData}
        renderRow={(item) => (
          <TableRow key={item.id}>
            <TableCell>{item.id}</TableCell>
            <TableCell>{item.name}</TableCell>
            <TableCell>{item.status}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(item) => (
          <Link key={item.id} href={`/admin/orders/${item.id}`}>
            <Typography as="span" variant="body" color="light-bg">
              {item.name}
            </Typography>
          </Link>
        )}
      />,
    );

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Cliente Um')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cliente Um' })).not.toBeInTheDocument();
  });

  it('renders mobile link cards with key fields below md instead of horizontal table rows', () => {
    setViewportMobile(true);

    render(
      <AdminTable<SampleRow>
        columns={['Código', 'Cliente', 'Status']}
        data={sampleData}
        renderRow={(item) => (
          <TableRow key={item.id}>
            <TableCell>{item.id}</TableCell>
            <TableCell>{item.name}</TableCell>
            <TableCell>{item.status}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(item) => (
          <Link key={item.id} href={`/admin/orders/${item.id}`} className="block p-4">
            <Typography as="span" variant="body" color="light-bg">
              {`${item.id} — ${item.name} (${item.status})`}
            </Typography>
          </Link>
        )}
      />,
    );

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const cardLink = screen.getByRole('link', { name: 'ord-1 — Cliente Um (Pago)' });
    expect(cardLink).toHaveAttribute('href', '/admin/orders/ord-1');
    expect(screen.getByRole('link', { name: 'ord-2 — Cliente Dois (Pendente)' })).toBeInTheDocument();
  });

  it('supports empty and error retry states in mobile view', () => {
    setViewportMobile(true);
    const onRetry = jest.fn();

    const { rerender } = render(
      <AdminTable<SampleRow>
        columns={['Código']}
        data={[]}
        emptyLabel="Nada aqui."
        renderRow={(item) => <TableRow key={item.id}><TableCell>{item.id}</TableCell></TableRow>}
        renderMobileCard={(item) => <div key={item.id}>{item.id}</div>}
      />,
    );

    expect(screen.getByText('Nada aqui.')).toBeInTheDocument();

    rerender(
      <AdminTable<SampleRow>
        columns={['Código']}
        data={[]}
        isError
        errorLabel="Erro de rede."
        onRetry={onRetry}
        renderRow={(item) => <TableRow key={item.id}><TableCell>{item.id}</TableCell></TableRow>}
        renderMobileCard={(item) => <div key={item.id}>{item.id}</div>}
      />,
    );

    expect(screen.getByText('Erro de rede.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /tentar novamente/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
