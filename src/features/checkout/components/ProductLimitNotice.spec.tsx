import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ProductLimitNotice } from './ProductLimitNotice';
import { productLimitNoticeMessage } from '../lib/productLimit';

describe('ProductLimitNotice', () => {
  it('states the limit as a persistent status line', () => {
    render(<ProductLimitNotice />);
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(productLimitNoticeMessage());
  });

  it('can be referenced by the control it explains', () => {
    render(<ProductLimitNotice id="limit-notice-1" />);
    expect(screen.getByRole('status')).toHaveAttribute('id', 'limit-notice-1');
  });

  it('hides the decorative icon from assistive technology', () => {
    const { container } = render(<ProductLimitNotice tone="dark" />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
