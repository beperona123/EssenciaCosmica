import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FeedbackModal } from './FeedbackModal';

describe('<FeedbackModal />', () => {
  describe('readability on the white card', () => {
    it('renders children in ink at full opacity, not the dark-surface cream colour', () => {
      render(
        <FeedbackModal isOpen onClose={jest.fn()} title="Pagamento Pix">
          <p>Aguardando o pagamento…</p>
        </FeedbackModal>,
      );

      const wrapper = screen.getByText('Aguardando o pagamento…').parentElement!;
      expect(wrapper.className).not.toContain('text-on-surface');
      expect(wrapper.className).not.toMatch(/\bopacity-\d+/);
      expect(wrapper).toHaveClass('text-[color:var(--color-text-on-image-light)]');
    });
  });

  describe('dismiss is never consent', () => {
    it('Esc on a proceed-only dialog closes without confirming', () => {
      const onConfirm = jest.fn();
      const onClose = jest.fn();
      render(
        <FeedbackModal
          isOpen
          onClose={onClose}
          onConfirm={onConfirm}
          title="Código enviado"
          confirmText="OK"
        />,
      );

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(onConfirm).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('backdrop click on a proceed-only dialog closes without confirming', () => {
      const onConfirm = jest.fn();
      const onClose = jest.fn();
      render(
        <FeedbackModal isOpen onClose={onClose} onConfirm={onConfirm} title="Prossiga" />,
      );

      // The backdrop is the first absolute-inset element behind the card.
      const backdrop = document.querySelector('.fixed.inset-0 > .absolute.inset-0');
      fireEvent.click(backdrop!);

      expect(onConfirm).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('the ✕ button dismisses without confirming', () => {
      const onConfirm = jest.fn();
      const onClose = jest.fn();
      render(<FeedbackModal isOpen onClose={onClose} onConfirm={onConfirm} title="Prossiga" />);

      fireEvent.click(screen.getByLabelText('Fechar'));

      expect(onConfirm).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('a confirmation dialog (with onCancel) ignores Esc and the backdrop entirely', () => {
      const onConfirm = jest.fn();
      const onCancel = jest.fn();
      const onClose = jest.fn();
      render(
        <FeedbackModal
          isOpen
          onClose={onClose}
          onConfirm={onConfirm}
          onCancel={onCancel}
          title="Tem certeza?"
        />,
      );

      fireEvent.keyDown(document, { key: 'Escape' });
      const backdrop = document.querySelector('.fixed.inset-0 > .absolute.inset-0');
      fireEvent.click(backdrop!);

      expect(onConfirm).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('dismissible={false}', () => {
    it('has no close button and ignores Escape and an overlay click', () => {
      const onClose = jest.fn();
      render(
        <FeedbackModal isOpen dismissible={false} onClose={onClose} onConfirm={jest.fn()} title="Escolha" />,
      );

      expect(screen.queryByLabelText('Fechar')).not.toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      const backdrop = document.querySelector('.fixed.inset-0 > .absolute.inset-0');
      fireEvent.click(backdrop!);

      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('destructive framing', () => {
    it('shows the irreversible-warning line and a destructive confirm button', () => {
      render(
        <FeedbackModal
          isOpen
          onClose={jest.fn()}
          onConfirm={jest.fn()}
          onCancel={jest.fn()}
          title="Deletar endereço?"
          confirmText="Deletar"
          destructive
        />,
      );

      expect(screen.getByText('Esta ação não pode ser desfeita.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Deletar' }).className).toMatch(/bg-error/);
    });

    it('a benign confirm dialog has no warning line and a neutral confirm button', () => {
      render(
        <FeedbackModal
          isOpen
          onClose={jest.fn()}
          onConfirm={jest.fn()}
          onCancel={jest.fn()}
          title="Salvar alterações?"
          confirmText="Confirmar"
        />,
      );

      expect(screen.queryByText('Esta ação não pode ser desfeita.')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Confirmar' }).className).not.toMatch(/bg-error/);
    });
  });

  describe('async confirm is single-fire', () => {
    it('disables the confirm button while an async onConfirm is in flight', async () => {
      let resolve!: () => void;
      const onConfirm = jest.fn(() => new Promise<void>((r) => { resolve = r; }));
      render(
        <FeedbackModal
          isOpen
          onClose={jest.fn()}
          onConfirm={onConfirm}
          onCancel={jest.fn()}
          title="Confirmar?"
          confirmText="Confirmar"
        />,
      );

      const btn = screen.getByRole('button', { name: 'Confirmar' });
      fireEvent.click(btn);
      fireEvent.click(btn);
      fireEvent.click(btn);

      expect(onConfirm).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(btn).toBeDisabled());

      resolve();
      await waitFor(() => expect(btn).not.toBeDisabled());
    });
  });
});
