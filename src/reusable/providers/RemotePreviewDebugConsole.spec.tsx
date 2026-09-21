import React from 'react';
import { render } from '@testing-library/react';
import VConsole from 'vconsole';
import { RemotePreviewDebugConsole } from './RemotePreviewDebugConsole';
import { appToast } from '@/lib/toast';

jest.mock('vconsole', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@/lib/toast', () => ({
  appToast: { error: jest.fn(), success: jest.fn(), info: jest.fn(), warning: jest.fn(), dismiss: jest.fn() },
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('RemotePreviewDebugConsole', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('does nothing when disabled', async () => {
    render(<RemotePreviewDebugConsole enabled={false} />);
    await flush();
    expect(VConsole).not.toHaveBeenCalled();
    expect(appToast.error).not.toHaveBeenCalled();
  });

  it('initializes vConsole without surfacing an error when it loads successfully', async () => {
    (VConsole as unknown as jest.Mock).mockImplementation(() => ({ destroy: jest.fn() }));

    render(<RemotePreviewDebugConsole enabled={true} />);
    await flush();

    expect(VConsole).toHaveBeenCalledTimes(1);
    expect(appToast.error).not.toHaveBeenCalled();
  });

  it('does not produce an unhandled rejection and surfaces the failure visibly when initialization fails', async () => {
    (VConsole as unknown as jest.Mock).mockImplementation(() => {
      throw new Error('blocked by dev-server cross-origin protection');
    });

    const unhandledRejection = jest.fn();
    process.on('unhandledRejection', unhandledRejection);

    render(<RemotePreviewDebugConsole enabled={true} />);
    await flush();

    process.off('unhandledRejection', unhandledRejection);

    expect(unhandledRejection).not.toHaveBeenCalled();
    expect(appToast.error).toHaveBeenCalledTimes(1);
  });
});
