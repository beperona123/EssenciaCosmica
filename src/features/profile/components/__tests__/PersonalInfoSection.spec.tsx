import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { PersonalInfoSection } from '../PersonalInfoSection';
import { mockPersonalInfo } from '../../data/mockProfile';
import { getProfileAction, updatePersonalDataAction } from '@/actions/profileActions';

describe('PersonalInfoSection', () => {
  const mockOnSave = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (getProfileAction as jest.Mock).mockResolvedValue({
      data: { firstName: '', lastName: '', email: '', phone: '', cpf: '' },
    });
  });

  const startEditing = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));

  it('loads the signed-in user\'s real data when no initialData is given, with e-mail read-only', async () => {
    (getProfileAction as jest.Mock).mockResolvedValue({
      data: {
        firstName: 'Marina',
        lastName: 'Costa',
        email: 'marina@real.com',
        phone: '(11) 91234-5678',
        cpf: '529.982.247-25',
      },
    });

    render(<PersonalInfoSection />);

    await waitFor(() => expect(screen.getByDisplayValue('Marina')).toBeInTheDocument());
    expect(screen.getByDisplayValue('marina@real.com')).toHaveAttribute('readonly');
    expect(screen.getByText(/entre em contato com o suporte/i)).toBeInTheDocument();
    // One section-level control replaces the per-field pencils.
    expect(screen.queryByLabelText('Editar campo')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Editar/ })).toHaveLength(1);
  });

  describe('the e-mail row', () => {
    it('is locked like the CEP-locked fields: the recessed style and a lock inside the field', () => {
      render(<PersonalInfoSection initialData={mockPersonalInfo} />);
      const email = screen.getByDisplayValue(mockPersonalInfo.email);

      expect(email).toHaveAttribute('readonly');
      expect(email.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-umber/8', 'border-transparent', 'text-umber/75']));
      expect(email.parentElement?.querySelector('[data-locked-icon]')).not.toBeNull();
      expect(email).toHaveAccessibleDescription(/não pode ser alterado aqui/i);
    });

    it('tells a Google account its e-mail comes from Google, not to contact support', () => {
      render(<PersonalInfoSection initialData={mockPersonalInfo} authProvider="GOOGLE" />);

      expect(screen.getByText('Seu e-mail vem da sua conta Google.')).toBeInTheDocument();
      expect(screen.queryByText(/entre em contato com o suporte/i)).not.toBeInTheDocument();
    });

    it('tells a password account to contact support', () => {
      render(<PersonalInfoSection initialData={mockPersonalInfo} authProvider="LOCAL" />);

      expect(screen.getByText(/entre em contato com o suporte/i)).toBeInTheDocument();
      expect(screen.queryByText('Seu e-mail vem da sua conta Google.')).not.toBeInTheDocument();
    });
  });

  it('renders in view mode: values are read-only text, not disabled, and nothing to save', () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);

    for (const value of [
      mockPersonalInfo.firstName,
      mockPersonalInfo.lastName,
      mockPersonalInfo.email,
      mockPersonalInfo.cpf,
      mockPersonalInfo.phone,
    ]) {
      const input = screen.getByDisplayValue(value);
      expect(input).toHaveAttribute('readonly');
      expect(input).not.toBeDisabled();
    }

    expect(screen.getByRole('heading', { name: 'Dados pessoais' })).toBeInTheDocument();
    expect(screen.queryByText('Salvar alterações')).not.toBeInTheDocument();
  });

  it('shows "Editar dados pessoais" as a visible button below every field, e-mail included', () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    const edit = screen.getByRole('button', { name: 'Editar dados pessoais' });

    expect(edit).toHaveTextContent('Editar dados pessoais');
    const email = screen.getByDisplayValue(mockPersonalInfo.email);
    expect(email.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Editar unlocks the whole section except the e-mail and focuses the first field', () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    startEditing();

    expect(screen.getByRole('heading', { name: 'Editando dados pessoais' })).toBeInTheDocument();
    for (const value of [mockPersonalInfo.firstName, mockPersonalInfo.lastName, mockPersonalInfo.cpf, mockPersonalInfo.phone]) {
      expect(screen.getByDisplayValue(value)).not.toHaveAttribute('readonly');
    }
    expect(screen.getByDisplayValue(mockPersonalInfo.firstName)).toHaveFocus();
    expect(screen.getByDisplayValue(mockPersonalInfo.email)).toHaveAttribute('readonly');
    expect(screen.getByText(/entre em contato com o suporte/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });

  it('marks a changed field "alterado"', () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    startEditing();

    fireEvent.change(screen.getByDisplayValue(mockPersonalInfo.firstName), { target: { value: 'João Novo' } });
    expect(screen.getByText('alterado')).toBeInTheDocument();
  });

  it('Cancelar after a change asks, and Descartar restores the saved value in view mode', async () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    startEditing();
    fireEvent.change(screen.getByDisplayValue(mockPersonalInfo.firstName), { target: { value: 'João Novo' } });

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));

    await waitFor(() => expect(screen.getByDisplayValue(mockPersonalInfo.firstName)).toHaveAttribute('readonly'));
    expect(screen.queryByDisplayValue('João Novo')).not.toBeInTheDocument();
  });

  it('opens the confirmation on save, and a successful save returns to view with the new value', async () => {
    (updatePersonalDataAction as jest.Mock).mockResolvedValue({ success: true });
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    startEditing();

    fireEvent.change(screen.getByDisplayValue(mockPersonalInfo.firstName), { target: { value: 'João Novo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(screen.getByText('Salvar alterações?')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(screen.getByText('Dados atualizados')).toBeInTheDocument());
    expect(screen.getByDisplayValue('João Novo')).toHaveAttribute('readonly');
    expect(screen.queryByText('alterado')).not.toBeInTheDocument();
    expect(mockOnSave).toHaveBeenCalled();
  });
});
