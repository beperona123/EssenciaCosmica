import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  DEFAULT_DESIGN_CONFIG,
  DesignSystemProvider,
  useDesignSystem,
} from './DesignSystemProvider';

function ConfigProbe() {
  const { config, updateConfig, resetConfig, importConfig } = useDesignSystem();
  return (
    <div>
      <span data-testid="primary-color">{config.colors.primary}</span>
      <button
        type="button"
        onClick={() => updateConfig({ colors: { primary: '#123456' } })}
      >
        update
      </button>
      <button type="button" onClick={resetConfig}>
        reset
      </button>
      <button
        type="button"
        onClick={() => importConfig(JSON.stringify({ colors: { primary: '#654321' } }))}
      >
        import-valid
      </button>
      <button type="button" onClick={() => importConfig('{invalid-json')}>
        import-invalid
      </button>
    </div>
  );
}

describe('DesignSystemProvider', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  it('renders children with DEFAULT_DESIGN_CONFIG when localStorage.getItem throws SecurityError', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    render(
      <DesignSystemProvider>
        <ConfigProbe />
      </DesignSystemProvider>,
    );

    expect(screen.getByTestId('primary-color').textContent).toBe(
      DEFAULT_DESIGN_CONFIG.colors.primary,
    );
  });

  it('loads and merges a saved config from localStorage when storage works', () => {
    localStorage.setItem(
      'essencia-design-config',
      JSON.stringify({ colors: { primary: '#ABCDEF' } }),
    );

    render(
      <DesignSystemProvider>
        <ConfigProbe />
      </DesignSystemProvider>,
    );

    expect(screen.getByTestId('primary-color').textContent).toBe('#ABCDEF');
  });

  it('does not crash when localStorage.setItem throws during updateConfig', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    render(
      <DesignSystemProvider>
        <ConfigProbe />
      </DesignSystemProvider>,
    );

    expect(() => {
      fireEvent.click(screen.getByRole('button', { name: 'update' }));
    }).not.toThrow();

    expect(screen.getByTestId('primary-color').textContent).toBe('#123456');
  });

  it('does not crash when localStorage.removeItem throws during resetConfig', () => {
    localStorage.setItem(
      'essencia-design-config',
      JSON.stringify({ colors: { primary: '#ABCDEF' } }),
    );
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    render(
      <DesignSystemProvider>
        <ConfigProbe />
      </DesignSystemProvider>,
    );

    expect(screen.getByTestId('primary-color').textContent).toBe('#ABCDEF');

    expect(() => {
      fireEvent.click(screen.getByRole('button', { name: 'reset' }));
    }).not.toThrow();

    expect(screen.getByTestId('primary-color').textContent).toBe(
      DEFAULT_DESIGN_CONFIG.colors.primary,
    );
  });

  it('updates config without crashing when localStorage.setItem throws during importConfig', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    render(
      <DesignSystemProvider>
        <ConfigProbe />
      </DesignSystemProvider>,
    );

    expect(() => {
      fireEvent.click(screen.getByRole('button', { name: 'import-valid' }));
    }).not.toThrow();

    expect(screen.getByTestId('primary-color').textContent).toBe('#654321');
  });

  it('still throws when importConfig receives invalid JSON', () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    let captured: ((json: string) => void) | undefined;

    function Capture() {
      const { importConfig } = useDesignSystem();
      React.useEffect(() => {
        captured = importConfig;
      }, [importConfig]);
      return null;
    }

    render(
      <DesignSystemProvider>
        <Capture />
      </DesignSystemProvider>,
    );

    expect(() => {
      act(() => {
        captured?.('{invalid-json');
      });
    }).toThrow();

    consoleSpy.mockRestore();
  });
});
