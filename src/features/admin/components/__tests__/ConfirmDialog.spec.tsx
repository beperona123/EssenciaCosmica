import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ConfirmDialog } from '../ConfirmDialog';

const baseProps = {
  isOpen: true,
  onClose: jest.fn(),
  onConfirm: jest.fn(),
  title: 'Excluir item?',
  confirmText: 'Excluir',
};

describe('<ConfirmDialog />', () => {
  it('paints the confirm button with the destructive colour when destructive', async () => {
    render(<ConfirmDialog {...baseProps} destructive />);
    const confirm = await screen.findByRole('button', { name: 'Excluir' });
    expect(confirm).toHaveClass('bg-error');
    expect(screen.getByRole('button', { name: 'Cancelar' })).not.toHaveClass('bg-error');
  });

  it('keeps a neutral confirm button by default', async () => {
    render(<ConfirmDialog {...baseProps} confirmText="Confirmar" />);
    const confirm = await screen.findByRole('button', { name: 'Confirmar' });
    expect(confirm).not.toHaveClass('bg-error');
  });

  it('shows the irreversible warning once when destructive uses default or irreversible description', async () => {
    const { rerender } = render(<ConfirmDialog {...baseProps} destructive />);
    await screen.findByRole('button', { name: 'Excluir' });
    expect(screen.getAllByText(/não pode(?:rá)? ser (?:desfeita|revertida)/i)).toHaveLength(1);

    rerender(
      <ConfirmDialog
        {...baseProps}
        destructive
        description="Esta ação não poderá ser desfeita. O produto será permanentemente removido."
      />,
    );
    expect(screen.getAllByText(/não pode(?:rá)? ser (?:desfeita|revertida)/i)).toHaveLength(1);
  });
});
