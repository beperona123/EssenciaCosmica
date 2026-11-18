import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';

let mockReadOnly = true;
jest.mock('@/reusable/ui/EditableSection', () => ({
  useEditableSection: () => ({
    fieldProps: mockReadOnly
      ? { variant: 'readOnlyView', readOnly: true }
      : { variant: 'editOnLight', readOnly: false },
  }),
}));

import { EditableStateSelect } from './EditableField';

// `address-cep-suggest-not-lock` moved the read-only UF text out of
// `StateSelect` (which no longer locks) into the section's view state.
describe('EditableStateSelect', () => {
  it('in view state shows the UF as readable read-only text', () => {
    mockReadOnly = true;
    render(<EditableStateSelect aria-label="Estado" value="SP" onChange={jest.fn()} />);
    const field = screen.getByLabelText('Estado');
    expect(field.tagName).toBe('INPUT');
    expect(field).toHaveAttribute('readonly');
    expect(field).toHaveValue('SP — São Paulo');
  });

  it('in edit state is the 27-option selector', () => {
    mockReadOnly = false;
    render(<EditableStateSelect aria-label="Estado" value="SP" onChange={jest.fn()} />);
    const field = screen.getByLabelText('Estado');
    expect(field.tagName).toBe('SELECT');
    expect(field).toHaveValue('SP');
  });
});
