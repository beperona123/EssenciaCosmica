import '@testing-library/jest-dom';
import React from 'react';
import { render } from '@testing-library/react';
import { StatusBadge } from '../StatusBadge';
import { ORDER_STATUS_LABELS } from '@/lib/constants/order-status';

/**
 * Admin status pills follow the semantic severity palette from
 * `admin-ui-consistency`: order statuses are coloured by severity
 * (`success` / `error` / `warning` / `info`) or read neutral for the two
 * pre-fulfilment happy-path stages; non-order badges keep the monochrome
 * `umber` treatment. Colours are design-system tokens — never hex literals.
 */
function classesFor(status: string): string {
  const { container, unmount } = render(<StatusBadge status={status} />);
  const el = container.querySelector('span');
  const className = el?.getAttribute('class') ?? '';
  unmount();
  return className;
}

const SEMANTIC = /\b(?:success|error|warning|info)\b/;

describe('StatusBadge — semantic severity palette', () => {
  it('CANCELLED uses the error token', () => {
    const cls = classesFor('CANCELLED');
    expect(cls).toMatch(/\berror\b/);
    expect(cls).not.toMatch(/\b(?:success|warning|info)\b/);
  });

  it('REPLACED (same cancelled severity family) uses the error token', () => {
    expect(classesFor('REPLACED')).toMatch(/\berror\b/);
  });

  it('DELIVERED uses the success token', () => {
    const cls = classesFor('DELIVERED');
    expect(cls).toMatch(/\bsuccess\b/);
    expect(cls).not.toMatch(/\b(?:error|warning|info)\b/);
  });

  it('SHIPPED uses the info token', () => {
    const cls = classesFor('SHIPPED');
    expect(cls).toMatch(/\binfo\b/);
    expect(cls).not.toMatch(/\b(?:error|warning|success)\b/);
  });

  it('AWAITING_PAYMENT uses the warning token', () => {
    const cls = classesFor('AWAITING_PAYMENT');
    expect(cls).toMatch(/\bwarning\b/);
    expect(cls).not.toMatch(/\b(?:error|success|info)\b/);
  });

  it('PAYMENT_APPROVED reads neutral (umber), not its buyer-side success severity', () => {
    const cls = classesFor('PAYMENT_APPROVED');
    expect(cls).toMatch(/\bumber\b/);
    expect(cls).not.toMatch(SEMANTIC);
  });

  it('SEPARATING reads neutral (umber), not its buyer-side info severity', () => {
    const cls = classesFor('SEPARATING');
    expect(cls).toMatch(/\bumber\b/);
    expect(cls).not.toMatch(SEMANTIC);
  });

  it.each(['DRAFT', 'ACTIVE', 'SOLD_OUT', 'PERCENTAGE', 'FIXED', 'inactive'])(
    'non-order variant %s keeps the monochrome umber treatment',
    (status) => {
      const cls = classesFor(status);
      expect(cls).toMatch(/\bumber\b/);
      expect(cls).not.toMatch(SEMANTIC);
    },
  );

  it('ACTIVE stays a filled umber pill; DRAFT stays outlined', () => {
    expect(classesFor('ACTIVE')).toMatch(/\bbg-umber\b/);
    expect(classesFor('DRAFT')).not.toMatch(/\bbg-umber\b/);
  });

  it('emits no hex colour literals', () => {
    for (const status of ['CANCELLED', 'DELIVERED', 'SHIPPED', 'AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'SEPARATING', 'DRAFT', 'ACTIVE']) {
      expect(classesFor(status)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });

  it('renders the pt-BR label for the status', () => {
    const { container } = render(<StatusBadge status="CANCELLED" />);
    expect(container.textContent).toBe(ORDER_STATUS_LABELS.CANCELLED);
  });
});

// admin-mobile-detail-and-forms 2.2: the admin raises text under 14 px on a phone, except badges.
describe('StatusBadge — badge marker', () => {
  it('carries data-badge so the phone text-size floor leaves its 12 px alone', () => {
    const { container } = render(<StatusBadge status="CANCELLED" />);
    expect(container.querySelector('span')).toHaveAttribute('data-badge');
  });
});
