import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { Input, inputVariants } from './input';

describe('inputVariants — view vs edit on light surfaces', () => {
  it('readOnlyView renders a quietly outlined, full-contrast read-only value (never disabled)', () => {
    render(<Input variant="readOnlyView" readOnly defaultValue="Marina" aria-label="Nome" />);
    const input = screen.getByLabelText('Nome');

    expect(input).toHaveAttribute('readonly');
    expect(input).not.toBeDisabled();
    // Outlined, so the value reads as a field that can be opened, not as plain text.
    expect(input.className.split(/\s+/)).toContain('border-umber/35');
    expect(input.className).toContain('bg-transparent');
    expect(input.className).toContain('text-umber');
    expect(input.className.split(/\s+/)).not.toContain('opacity-50');
  });

  it('editOnLight renders a translucent filled field with a full umber border and a secondary focus ring', () => {
    const classes = inputVariants({ variant: 'editOnLight' }).split(/\s+/);

    expect(classes).toContain('bg-pure-white/60');
    expect(classes).toContain('backdrop-blur-sm');
    expect(classes).not.toContain('bg-pure-white');
    expect(classes).toContain('border-umber');
    expect(classes).toContain('text-umber');
    expect(classes).toContain('focus-visible:ring-secondary');
  });
});
