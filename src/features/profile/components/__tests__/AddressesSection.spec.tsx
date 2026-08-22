import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { AddressesSection } from '../AddressesSection';
import { mockAddresses } from '../../data/mockProfile';

describe('AddressesSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the list of addresses', () => {
    render(<AddressesSection initialAddresses={mockAddresses} />);
    
    expect(screen.getByText('Praça da Sé, 1')).toBeInTheDocument();
    expect(screen.getByText('Endereço principal')).toBeInTheDocument();
    
    expect(screen.getByText('Av. Brigadeiro Faria Lima, 3477')).toBeInTheDocument();
  });

  it('renders "Adicionar endereço" button when less than 6 addresses', () => {
    render(<AddressesSection initialAddresses={mockAddresses} />);
    
    expect(screen.getByText('Adicionar endereço')).toBeInTheDocument();
  });

  it('switches to add address form when clicking add button', () => {
    render(<AddressesSection initialAddresses={mockAddresses} />);
    
    fireEvent.click(screen.getByText('Adicionar endereço'));
    
    expect(screen.queryByText('Praça da Sé, 1')).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('CEP')).toBeInTheDocument();
    expect(screen.getByText('Adicionar endereço', { selector: 'button' })).toBeInTheDocument();
    expect(screen.getByText('Voltar')).toBeInTheDocument();
  });

  it('switches to edit address form when clicking an address card', () => {
    render(<AddressesSection initialAddresses={mockAddresses} />);
    
    // We assume the card has an edit button with label "Editar endereço" or we can just click the card if the whole card is clickable.
    const editButtons = screen.getAllByLabelText('Editar endereço');
    fireEvent.click(editButtons[0]);
    
    expect(screen.queryByText('Praça da Sé, 1')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('01001-000')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Praça da Sé')).toBeInTheDocument();
    expect(screen.getByText('Salvar endereço')).toBeInTheDocument();
    expect(screen.getByText('Voltar')).toBeInTheDocument();
  });

  it('returns to list when clicking Voltar in form', () => {
    render(<AddressesSection initialAddresses={mockAddresses} />);
    
    fireEvent.click(screen.getByText('Adicionar endereço'));
    fireEvent.click(screen.getByText('Voltar'));
    
    expect(screen.getByText('Praça da Sé, 1')).toBeInTheDocument();
  });
});
