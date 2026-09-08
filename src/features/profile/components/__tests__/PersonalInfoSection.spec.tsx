import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { PersonalInfoSection } from '../PersonalInfoSection';
import { mockPersonalInfo } from '../../data/mockProfile';
import { getProfileAction } from '@/actions/profileActions';

describe('PersonalInfoSection', () => {
  const mockOnSave = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (getProfileAction as jest.Mock).mockResolvedValue({
      data: { firstName: '', lastName: '', email: '', phone: '', cpf: '' },
    });
  });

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
    expect(screen.getByDisplayValue('marina@real.com')).toBeDisabled();
    // The e-mail field has no edit affordance — a support hint instead.
    expect(screen.getByText(/entre em contato com o suporte/i)).toBeInTheDocument();
    expect(screen.getAllByLabelText('Editar campo')).toHaveLength(4); // not e-mail
  });

  it('renders correctly in view mode (readonly)', () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    
    expect(screen.getByDisplayValue(mockPersonalInfo.firstName)).toBeDisabled();
    expect(screen.getByDisplayValue(mockPersonalInfo.lastName)).toBeDisabled();
    expect(screen.getByDisplayValue(mockPersonalInfo.email)).toBeDisabled();
    expect(screen.getByDisplayValue(mockPersonalInfo.cpf)).toBeDisabled();
    expect(screen.getByDisplayValue(mockPersonalInfo.phone)).toBeDisabled();
    
    expect(screen.queryByText('Salvar alterações')).not.toBeInTheDocument();
  });

  it('enables edit mode when clicking the edit button', () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    
    // Supondo que tem um botão de editar geral ou por campo. 
    // Como a documentação diz: "cada campo possui um ícone de edição; ao clicar no ícone, o campo correspondente é liberado. 
    // O usuário pode editar vários campos simultaneamente."
    // Vamos testar clicando no botão de editar do primeiro nome.
    const editButtons = screen.getAllByLabelText('Editar campo');
    fireEvent.click(editButtons[0]); // Editar firstName
    
    expect(screen.getByDisplayValue(mockPersonalInfo.firstName)).not.toBeDisabled();
    expect(screen.getByText('Salvar alterações')).toBeInTheDocument();
  });

  it('opens confirmation modal on save', async () => {
    render(<PersonalInfoSection initialData={mockPersonalInfo} onSave={mockOnSave} />);
    
    const editButtons = screen.getAllByLabelText('Editar campo');
    fireEvent.click(editButtons[0]);
    
    const firstNameInput = screen.getByDisplayValue(mockPersonalInfo.firstName);
    fireEvent.change(firstNameInput, { target: { value: 'João Novo' } });
    
    fireEvent.click(screen.getByText('Salvar alterações'));
    
    await waitFor(() => {
      expect(screen.getByText('Salvar alterações?')).toBeInTheDocument();
    });
  });
});
