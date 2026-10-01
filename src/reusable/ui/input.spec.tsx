import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { Input, inputVariants } from './input';

describe('inputVariants — view vs edit on light surfaces', () => {
  it('readOnlyView renders a borderless, full-contrast read-only value (never disabled)', () => {
    render(<Input variant="readOnlyView" readOnly defaultValue="Marina" aria-label="Nome" />);
    const input = screen.getByLabelText('Nome');

    expect(input).toHaveAttribute('readonly');
    expect(input).not.toBeDisabled();
    expect(input.className).toContain('border-transparent');
    expect(input.className).toContain('bg-transparent');
    expect(input.className).toContain('text-umber');
    expect(input.className.split(/\s+/)).not.toContain('opacity-50');
  });

  it('editOnLight renders a filled field with a full umber border and a secondary focus ring', () => {
    const classes = inputVariants({ variant: 'editOnLight' });

    expect(classes).toContain('bg-pure-white');
    expect(classes).toContain('border-umber');
    expect(classes).toContain('text-umber');
    expect(classes).toContain('focus-visible:ring-secondary');
  });
});
