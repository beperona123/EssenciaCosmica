import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { CustomerAddress } from '../CustomerAddress';

// admin-layout-legibility AD27.
describe('CustomerAddress', () => {
  it('puts the street line and the district line in separate blocks, so they never glue', () => {
    render(
      <CustomerAddress
        address={{ street: 'Rua A', number: '10', complement: 'Casa', district: 'Vila Monumento', city: 'São Paulo', state: 'SP', cep: '01000-000' }}
      />,
    );
    const first = screen.getByText('Rua A, 10, Casa');
    const second = screen.getByText('Vila Monumento — São Paulo, SP — 01000-000');
    expect(first.tagName).toBe('P');
    expect(second.tagName).toBe('P');
    expect(first).not.toBe(second);
  });
});
