import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { PasswordRequirements } from '../PasswordRequirements';

describe('PasswordRequirements (auth-terms-and-entry-fixes B-10)', () => {
  it('lists the new rule and marks "#" as a special character', () => {
    render(<PasswordRequirements password="#" />);
    const item = screen.getByText('Um caractere especial (ex: !@#$%&*)');
    expect(item.closest('li')).toHaveClass('text-green-600');
  });
});
