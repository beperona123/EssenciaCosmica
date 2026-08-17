import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { AuthStepIndicator } from '../AuthStepIndicator';

describe('AuthStepIndicator', () => {
  const steps = [
    { title: 'E-mail' },
    { title: 'Código' },
    { title: 'Dados' },
    { title: 'Senha' }
  ];

  it('renders all step titles', () => {
    render(<AuthStepIndicator steps={steps} currentStep={0} />);
    
    expect(screen.getByText('E-mail')).toBeInTheDocument();
    expect(screen.getByText('Código')).toBeInTheDocument();
    expect(screen.getByText('Dados')).toBeInTheDocument();
    expect(screen.getByText('Senha')).toBeInTheDocument();
  });

  it('highlights the current step', () => {
    render(<AuthStepIndicator steps={steps} currentStep={2} />);
    
    // O texto "Dados" deve ter alguma indicação de estar ativo.
    // Baseado na nossa implementação, usaremos data-state="active"
    const currentElement = screen.getByText('Dados').closest('div');
    expect(currentElement).toHaveAttribute('data-state', 'active');
    
    // O texto "E-mail" deve estar completo
    const previousElement = screen.getByText('E-mail').closest('div');
    expect(previousElement).toHaveAttribute('data-state', 'completed');
  });
});
