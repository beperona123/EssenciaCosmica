import React from 'react';
import { toast as sonnerToast } from 'sonner';
import { appToast } from './toast';
import { productLimitToastMessage } from '@/features/checkout/lib/productLimit';

jest.mock('sonner', () => ({
  toast: { custom: jest.fn(), dismiss: jest.fn() },
}));

describe('appToast.productLimit', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the limit sentence in the warning look, not the red error look', () => {
    appToast.productLimit();

    const custom = sonnerToast.custom as jest.Mock;
    expect(custom).toHaveBeenCalledTimes(1);
    const render = custom.mock.calls[0]![0] as (id: string) => React.ReactElement<{ title: string; type: string }>;
    const element = render('toast-1');
    expect(element.props.type).toBe('warning');
    expect(element.props.title).toBe(productLimitToastMessage());
  });

  it('shows one toast for repeated taps instead of stacking them', () => {
    appToast.productLimit();
    appToast.productLimit();

    const options = (sonnerToast.custom as jest.Mock).mock.calls.map((call) => call[1] as { id?: string });
    expect(options[0]!.id).toBeDefined();
    expect(options[1]!.id).toBe(options[0]!.id);
  });
});
