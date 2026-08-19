import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import React, { useState } from 'react';
import { CpfInput } from '../CpfInput';
import { PhoneInput } from '../PhoneInput';
import { CepInput } from '../CepInput';
import { PasswordInput } from '../PasswordInput';

import userEvent from '@testing-library/user-event';

describe('Masked Inputs', () => {
  it('CpfInput should apply correct mask', async () => {
    const TestComponent = () => {
      const [val, setVal] = useState('');
      return <CpfInput value={val} onAccept={(value) => setVal(value)} data-testid="cpf" />;
    };
    render(<TestComponent />);
    
    const input = screen.getByTestId('cpf');
    await userEvent.type(input, '12345678900');
    
    expect(input).toHaveValue('123.456.789-00');
  });

  it('PhoneInput should apply correct mask', async () => {
    const TestComponent = () => {
      const [val, setVal] = useState('');
      return <PhoneInput value={val} onAccept={(value) => setVal(value)} data-testid="phone" />;
    };
    render(<TestComponent />);
    
    const input = screen.getByTestId('phone');
    await userEvent.type(input, '11999999999');
    
    expect(input).toHaveValue('(11) 99999-9999');
  });

  it('CepInput should apply correct mask', async () => {
    const TestComponent = () => {
      const [val, setVal] = useState('');
      return <CepInput value={val} onAccept={(value) => setVal(value)} data-testid="cep" />;
    };
    render(<TestComponent />);
    
    const input = screen.getByTestId('cep');
    await userEvent.type(input, '01001000');
    
    expect(input).toHaveValue('01001-000');
  });
});

describe('PasswordInput', () => {
  it('should toggle password visibility', () => {
    render(<PasswordInput data-testid="password" />);
    
    const input = screen.getByTestId('password');
    const toggleButton = screen.getByRole('button', { name: /mostrar|ocultar/i });
    
    expect(input).toHaveAttribute('type', 'password');
    
    fireEvent.click(toggleButton);
    expect(input).toHaveAttribute('type', 'text');
    
    fireEvent.click(toggleButton);
    expect(input).toHaveAttribute('type', 'password');
  });
});
