import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { AddressCard } from '../AddressCard';
import type { AddressData } from '../../schemas/profile.schema';

const ADDRESS: AddressData = {
  id: 'a1',
  zipCode: '01310-100',
  street: 'Avenida Paulista',
  number: '1000',
  complement: 'Apto 12',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  isMain: false,
};

describe('AddressCard — the card is the edit control (profile-field-edit-state D5)', () => {
  it('clicking anywhere on the card body edits the address', () => {
    const onEdit = jest.fn();
    render(<AddressCard address={ADDRESS} onEdit={onEdit} onDelete={jest.fn()} />);

    // The stretched edit button covers the card, so a click on its text lands on it.
    fireEvent.click(screen.getByRole('button', { name: 'Editar endereço Avenida Paulista, 1000' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('address-card-a1').className).toMatch(/\bcursor-pointer\b/);
  });

  it('the edit button covers the whole card and names the address', () => {
    render(<AddressCard address={ADDRESS} onEdit={jest.fn()} />);
    const edit = screen.getByRole('button', { name: 'Editar endereço Avenida Paulista, 1000' });

    expect(edit.className).toMatch(/after:absolute/);
    expect(edit.className).toMatch(/after:inset-0/);
  });

  it('delete only deletes, and sits above the stretched edit area', () => {
    const onEdit = jest.fn();
    const onDelete = jest.fn();
    render(<AddressCard address={ADDRESS} onEdit={onEdit} onDelete={onDelete} />);
    const remove = screen.getByRole('button', { name: 'Excluir endereço' });

    fireEvent.click(remove);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onEdit).not.toHaveBeenCalled();
    expect(remove.className).toMatch(/\bz-10\b/);
  });

  it('shows the pencil at rest, faded, and sharpens it on hover or focus — not hover-only', () => {
    render(<AddressCard address={ADDRESS} onEdit={jest.fn()} />);
    const pencil = screen.getByTestId('address-card-a1-pencil');
    const classes = pencil.className.split(/\s+/);

    expect(classes).not.toContain('opacity-0');
    expect(classes).not.toContain('lg:opacity-0');
    expect(classes.some((c) => /^opacity-(30|35|40)$/.test(c))).toBe(true);
    expect(classes).toContain('group-hover:opacity-100');
    expect(classes).toContain('group-focus-within:opacity-100');
  });
});
