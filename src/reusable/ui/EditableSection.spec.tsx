import '@testing-library/jest-dom';
import { render, screen, fireEvent, act } from '@testing-library/react';
import React, { useState } from 'react';
import {
  EditableSection,
  EditingGuardProvider,
  useEditableSection,
  useEditingGuard,
} from './EditableSection';

function Field({ name }: { name: string }) {
  const { fieldProps } = useEditableSection();
  return <input aria-label={name} defaultValue={name} {...fieldProps} />;
}

interface HarnessProps {
  id?: string;
  title?: string;
  initiallyDirty?: boolean;
  onDiscard?: () => void;
}

function Harness({ id = 'personal', title = 'Dados pessoais', initiallyDirty = false, onDiscard = jest.fn() }: HarnessProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isDirty, setIsDirty] = useState(initiallyDirty);
  return (
    <EditableSection
      id={id}
      title={title}
      editingTitle={`Editando ${title.toLowerCase()}`}
      editLabel={`Editar ${title.toLowerCase()}`}
      isEditing={isEditing}
      onEditingChange={setIsEditing}
      isDirty={isDirty}
      onDiscard={() => {
        setIsDirty(false);
        onDiscard();
      }}
    >
      <Field name={`${title} campo 1`} />
      <Field name={`${title} campo 2`} />
      <button type="button" onClick={() => setIsDirty(true)}>sujar {title}</button>
      <EditableSection.Actions saveLabel="Salvar alterações" />
    </EditableSection>
  );
}

describe('EditableSection', () => {
  it('adds no left padding on a phone, so the content stays centred (M-09); the accent bar sits in the page gutter', () => {
    render(<Harness />);
    const section = screen.getByTestId('editable-section-personal');
    expect(section).toHaveClass('lg:pl-6');
    expect(section).not.toHaveClass('pl-5');
    const bar = section.querySelector('span[aria-hidden="true"]');
    expect(bar).toHaveClass('-left-3', 'lg:left-0');
    expect(bar).not.toHaveClass('left-0');
  });

  it('starts in view: read-only fields, the Editar control, no save/cancel', () => {
    render(<Harness />);

    expect(screen.getByRole('heading', { name: 'Dados pessoais' })).toBeInTheDocument();
    expect(screen.getByLabelText('Dados pessoais campo 1')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Dados pessoais campo 1')).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Editar dados pessoais' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar alterações' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
  });

  it('puts "Editar" after the fields as a filled button whose visible text is its name', () => {
    render(<Harness />);
    const edit = screen.getByRole('button', { name: 'Editar dados pessoais' });
    const lastField = screen.getByLabelText('Dados pessoais campo 2');

    // Where "Salvar alterações" appears in edit, not in the header.
    expect(lastField.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(edit).toHaveTextContent('Editar dados pessoais');
    expect(edit).toHaveAttribute('type', 'button');
    expect(edit.className).toMatch(/\bbg-/);
  });

  it('Editar switches the whole section to edit and focuses the first field', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));

    expect(screen.getByRole('heading', { name: 'Editando dados pessoais' })).toBeInTheDocument();
    expect(screen.getByLabelText('Dados pessoais campo 1')).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText('Dados pessoais campo 2')).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText('Dados pessoais campo 1')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Salvar alterações' })).toHaveAttribute('type', 'submit');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar dados pessoais' })).not.toBeInTheDocument();
    expect(screen.getByTestId('editable-section-personal')).toHaveAttribute('data-editing', 'true');
  });

  it('Cancel with no changes returns to view without asking', () => {
    const onDiscard = jest.fn();
    render(<Harness onDiscard={onDiscard} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dados pessoais' })).toBeInTheDocument();
    expect(onDiscard).toHaveBeenCalled();
  });

  it('Escape with no changes returns to view without asking', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.keyDown(screen.getByLabelText('Dados pessoais campo 1'), { key: 'Escape' });

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dados pessoais' })).toBeInTheDocument();
  });

  it('Cancel with changes asks; "Continuar editando" keeps the edit state and the changes', () => {
    const onDiscard = jest.fn();
    render(<Harness onDiscard={onDiscard} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'sujar Dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));

    expect(screen.getByRole('heading', { name: 'Editando dados pessoais' })).toBeInTheDocument();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('Escape with changes asks; "Descartar" restores and returns to view', () => {
    const onDiscard = jest.fn();
    render(<Harness onDiscard={onDiscard} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'sujar Dados pessoais' }));
    fireEvent.keyDown(screen.getByLabelText('Dados pessoais campo 1'), { key: 'Escape' });

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'Dados pessoais' })).toBeInTheDocument();
  });

  it('can render without its own header for always-editing forms', () => {
    render(
      <EditableSection
        id="address"
        title="Endereço"
        isEditing
        onEditingChange={jest.fn()}
        isDirty={false}
        onDiscard={jest.fn()}
        showHeader={false}
      >
        <Field name="CEP" />
      </EditableSection>,
    );

    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByLabelText('CEP')).not.toHaveAttribute('readonly');
  });
});

describe('EditingGuardProvider', () => {
  function Page({ onNavigate }: { onNavigate: () => void }) {
    return (
      <EditingGuardProvider>
        <Harness id="personal" title="Dados pessoais" />
        <Harness id="other" title="Outra seção" />
        <NavButton onNavigate={onNavigate} />
      </EditingGuardProvider>
    );
  }

  function NavButton({ onNavigate }: { onNavigate: () => void }) {
    const guard = useEditingGuard();
    return <button type="button" onClick={() => guard(onNavigate)}>navegar</button>;
  }

  it('starting another section closes a clean one first (one section edits at a time)', () => {
    render(<Page onNavigate={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar outra seção' }));

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dados pessoais' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Editando outra seção' })).toBeInTheDocument();
  });

  it('starting another section while one is dirty asks first', () => {
    render(<Page onNavigate={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'sujar Dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar outra seção' }));

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Editando outra seção' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.getByRole('heading', { name: 'Dados pessoais' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Editando outra seção' })).toBeInTheDocument();
  });

  it('navigating away runs immediately when nothing is dirty, and asks when something is', () => {
    const onNavigate = jest.fn();
    render(<Page onNavigate={onNavigate} />);

    fireEvent.click(screen.getByRole('button', { name: 'navegar' }));
    expect(onNavigate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'sujar Dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'navegar' }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(onNavigate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'navegar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it('registers beforeunload only while a section is dirty', () => {
    const add = jest.spyOn(window, 'addEventListener');
    const remove = jest.spyOn(window, 'removeEventListener');
    render(<Page onNavigate={jest.fn()} />);

    const beforeUnloadAdds = () => add.mock.calls.filter(([type]) => type === 'beforeunload').length;
    expect(beforeUnloadAdds()).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.click(screen.getByRole('button', { name: 'sujar Dados pessoais' }));
    expect(beforeUnloadAdds()).toBe(1);

    const event = new Event('beforeunload', { cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(remove.mock.calls.some(([type]) => type === 'beforeunload')).toBe(true);

    add.mockRestore();
    remove.mockRestore();
  });

  it('without a provider, the guard runs the action immediately', () => {
    const onNavigate = jest.fn();
    function Bare() {
      const guard = useEditingGuard();
      return <button type="button" onClick={() => guard(onNavigate)}>navegar</button>;
    }
    render(<Bare />);
    fireEvent.click(screen.getByRole('button', { name: 'navegar' }));
    expect(onNavigate).toHaveBeenCalled();
  });
});
