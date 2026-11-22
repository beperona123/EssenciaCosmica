
import {
  canTransition,
  assertCanTransition,
  adminSelectableFrom,
} from './orderStatusMachine';
import { ValidationError, ConflictError } from '@/lib/errors';

describe('order-status-machine', () => {
  describe('customer actor (fix-one-pending-order-and-buyer-cancel)', () => {
    it('lets the buyer cancel only while the order awaits payment', () => {
      expect(canTransition('AWAITING_PAYMENT', 'CANCELLED', 'customer')).toBe(true);
      expect(canTransition('PAYMENT_APPROVED', 'CANCELLED', 'customer')).toBe(false);
      expect(canTransition('SEPARATING', 'CANCELLED', 'customer')).toBe(false);
      expect(canTransition('SHIPPED', 'CANCELLED', 'customer')).toBe(false);
    });

    it('never lets the buyer approve, ship or deliver', () => {
      expect(canTransition('AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'customer')).toBe(false);
      expect(canTransition('PAYMENT_APPROVED', 'SHIPPED', 'customer')).toBe(false);
      expect(canTransition('SHIPPED', 'DELIVERED', 'customer')).toBe(false);
    });
  });

  describe('canTransition', () => {
    it('accepts permitted edges for each actor', () => {
      expect(canTransition('AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'gateway')).toBe(true);
      expect(canTransition('AWAITING_PAYMENT', 'CANCELLED', 'system')).toBe(true);
      
      expect(canTransition('PAYMENT_APPROVED', 'SEPARATING', 'admin')).toBe(true);
      expect(canTransition('PAYMENT_APPROVED', 'SHIPPED', 'system')).toBe(true);
      expect(canTransition('PAYMENT_APPROVED', 'CANCELLED', 'admin')).toBe(true);
      expect(canTransition('PAYMENT_APPROVED', 'REPLACED', 'admin')).toBe(true);
      
      expect(canTransition('SEPARATING', 'SHIPPED', 'admin')).toBe(true);
      expect(canTransition('SEPARATING', 'SHIPPED', 'system')).toBe(true);
      expect(canTransition('SEPARATING', 'DELIVERED', 'admin')).toBe(true);
      expect(canTransition('SEPARATING', 'DELIVERED', 'system')).toBe(true);
      expect(canTransition('SEPARATING', 'CANCELLED', 'admin')).toBe(true);
      expect(canTransition('SEPARATING', 'REPLACED', 'admin')).toBe(true);
      
      expect(canTransition('SHIPPED', 'DELIVERED', 'admin')).toBe(true);
      expect(canTransition('SHIPPED', 'DELIVERED', 'system')).toBe(true);
      expect(canTransition('SHIPPED', 'CANCELLED', 'admin')).toBe(true);
    });

    it('rejects from === to', () => {
      expect(canTransition('SEPARATING', 'SEPARATING', 'admin')).toBe(false);
      expect(canTransition('SHIPPED', 'SHIPPED', 'system')).toBe(false);
    });

    it('rejects backwards transitions', () => {
      expect(canTransition('SHIPPED', 'SEPARATING', 'admin')).toBe(false);
      expect(canTransition('DELIVERED', 'SHIPPED', 'admin')).toBe(false);
      expect(canTransition('SEPARATING', 'PAYMENT_APPROVED', 'admin')).toBe(false);
    });

    it('rejects out of terminal statuses', () => {
      expect(canTransition('CANCELLED', 'SEPARATING', 'admin')).toBe(false);
      expect(canTransition('DELIVERED', 'SEPARATING', 'admin')).toBe(false);
      expect(canTransition('REPLACED', 'SEPARATING', 'admin')).toBe(false);
    });

    it('rejects admin out of AWAITING_PAYMENT', () => {
      expect(canTransition('AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'admin')).toBe(false);
      expect(canTransition('AWAITING_PAYMENT', 'CANCELLED', 'admin')).toBe(false);
    });

    it('rejects admin skipping SEPARATING', () => {
      expect(canTransition('PAYMENT_APPROVED', 'SHIPPED', 'admin')).toBe(false);
      expect(canTransition('PAYMENT_APPROVED', 'DELIVERED', 'admin')).toBe(false);
    });
  });

  describe('assertCanTransition', () => {
    it('throws ValidationError for a target status the actor may never set', () => {
      expect(() => assertCanTransition('PAYMENT_APPROVED', 'SHIPPED', 'gateway'))
        .toThrow(ValidationError);
      expect(() => assertCanTransition('SEPARATING', 'REPLACED', 'system'))
        .toThrow(ValidationError);
    });

    it('throws ConflictError for an illegal edge from the current status', () => {
      expect(() => assertCanTransition('SHIPPED', 'SEPARATING', 'admin'))
        .toThrow(ConflictError);
      expect(() => assertCanTransition('CANCELLED', 'SHIPPED', 'admin'))
        .toThrow(ConflictError);
    });

    it('does not throw for valid edges', () => {
      expect(() => assertCanTransition('SEPARATING', 'SHIPPED', 'admin')).not.toThrow();
    });
  });

  describe('adminSelectableFrom', () => {
    it('returns empty array for AWAITING_PAYMENT', () => {
      expect(adminSelectableFrom('AWAITING_PAYMENT')).toEqual([]);
    });

    it('returns empty array for terminal statuses', () => {
      expect(adminSelectableFrom('DELIVERED')).toEqual([]);
      expect(adminSelectableFrom('CANCELLED')).toEqual([]);
      expect(adminSelectableFrom('REPLACED')).toEqual([]);
    });

    it('returns valid forward choices from PAYMENT_APPROVED', () => {
      expect(adminSelectableFrom('PAYMENT_APPROVED')).toEqual(['SEPARATING', 'CANCELLED']);
    });

    it('returns only CANCELLED from SEPARATING — leaving separation means recording the dispatch first (manual-fulfilment D5)', () => {
      expect(adminSelectableFrom('SEPARATING')).toEqual(['CANCELLED']);
    });

    it('keeps the admin SEPARATING → SHIPPED edge itself: the recorded dispatch uses it', () => {
      expect(canTransition('SEPARATING', 'SHIPPED', 'admin')).toBe(true);
    });

    it('returns valid forward choices from SHIPPED', () => {
      expect(adminSelectableFrom('SHIPPED')).toEqual(['DELIVERED', 'CANCELLED']);
    });
    
    it('never includes REPLACED', () => {
      expect(adminSelectableFrom('PAYMENT_APPROVED')).not.toContain('REPLACED');
      expect(adminSelectableFrom('SEPARATING')).not.toContain('REPLACED');
    });
  });
});
