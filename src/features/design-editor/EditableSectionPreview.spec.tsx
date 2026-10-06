import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { EditableSectionPreview } from './EditableSectionPreview';

describe('EditableSectionPreview (design editor)', () => {
  it('shows the section in view, lifts it into edit, and shows both input variants', () => {
    render(<EditableSectionPreview />);

    expect(screen.getByDisplayValue('Marina')).toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    expect(screen.getByRole('heading', { name: 'Editando dados pessoais' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Marina')).not.toHaveAttribute('readonly');

    expect(screen.getByLabelText('readOnlyView')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('editOnLight')).not.toHaveAttribute('readonly');
  });
});
