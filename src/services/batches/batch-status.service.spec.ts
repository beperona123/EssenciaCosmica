// batch-status.service.ts imports the real (ESM-only) @/prisma/db for
// hasConflictingSellableBatch, which the CJS unit-test runner can't
// require() — stub it out (unused by the pure functions this file tests).
jest.mock('@/prisma/db', () => ({ db: { orm: { public: { Batch: { where: jest.fn() } } } } }));

import { planLaunchSweep, resolveAutoSoldOut, resolveStatusAfterSale, selectDueForLaunch } from './batch-status.service';

const NOW = new Date('2026-09-16T12:00:00Z');
const PAST = '2026-09-10T00:00:00Z';
const FUTURE = '2026-12-01T00:00:00Z';

const batch = (over: Partial<{
  id: string;
  status: 'DRAFT' | 'PRE_SALE' | 'ACTIVE' | 'SOLD_OUT';
  launchDate: string | null;
  availableQuantity: number;
}> = {}) => ({
  id: over.id ?? 'batch-1',
  status: over.status ?? 'PRE_SALE',
  launchDate: 'launchDate' in over ? over.launchDate! : PAST,
  availableQuantity: over.availableQuantity ?? 10,
});

describe('planLaunchSweep', () => {
  it('advances a PRE_SALE batch with a past launchDate and stock to ACTIVE', () => {
    const plan = planLaunchSweep([batch({ id: 'b1', launchDate: PAST, availableQuantity: 5 })], NOW);
    expect(plan).toEqual([{ batchId: 'b1', toStatus: 'ACTIVE' }]);
  });

  it('advances a PRE_SALE batch with a past launchDate and zero stock to SOLD_OUT', () => {
    const plan = planLaunchSweep([batch({ id: 'b1', launchDate: PAST, availableQuantity: 0 })], NOW);
    expect(plan).toEqual([{ batchId: 'b1', toStatus: 'SOLD_OUT' }]);
  });

  it('leaves a PRE_SALE batch with a future launchDate unchanged', () => {
    const plan = planLaunchSweep([batch({ id: 'b1', launchDate: FUTURE })], NOW);
    expect(plan).toEqual([]);
  });

  it('leaves a PRE_SALE batch with a null launchDate unchanged', () => {
    const plan = planLaunchSweep([batch({ id: 'b1', launchDate: null })], NOW);
    expect(plan).toEqual([]);
  });

  it('never advances a DRAFT batch, even with a past launchDate', () => {
    const plan = planLaunchSweep([batch({ id: 'b1', status: 'DRAFT', launchDate: PAST })], NOW);
    expect(plan).toEqual([]);
  });

  it('never advances an already-ACTIVE or SOLD_OUT batch', () => {
    const plan = planLaunchSweep(
      [
        batch({ id: 'b1', status: 'ACTIVE', launchDate: PAST }),
        batch({ id: 'b2', status: 'SOLD_OUT', launchDate: PAST }),
      ],
      NOW,
    );
    expect(plan).toEqual([]);
  });
});

describe('selectDueForLaunch', () => {
  it('selects only PRE_SALE batches whose launchDate has passed', () => {
    const due = selectDueForLaunch(
      [
        batch({ id: 'due', status: 'PRE_SALE', launchDate: PAST }),
        batch({ id: 'future', status: 'PRE_SALE', launchDate: FUTURE }),
        batch({ id: 'draft', status: 'DRAFT', launchDate: PAST }),
      ],
      NOW,
    );
    expect(due.map((b) => b.id)).toEqual(['due']);
  });
});

describe('resolveAutoSoldOut', () => {
  it('resolves ACTIVE with zero stock to SOLD_OUT', () => {
    expect(resolveAutoSoldOut('ACTIVE', 0)).toBe('SOLD_OUT');
  });

  it('leaves ACTIVE with stock as ACTIVE', () => {
    expect(resolveAutoSoldOut('ACTIVE', 5)).toBe('ACTIVE');
  });

  it('does not apply to non-ACTIVE statuses', () => {
    expect(resolveAutoSoldOut('DRAFT', 0)).toBe('DRAFT');
    expect(resolveAutoSoldOut('PRE_SALE', 0)).toBe('PRE_SALE');
  });
});

describe('resolveStatusAfterSale (fix-order-zero-stock-marks-sold-out)', () => {
  it('closes an ACTIVE or PRE_SALE batch when the sale takes the last unit', () => {
    expect(resolveStatusAfterSale('ACTIVE', 0)).toEqual({ status: 'SOLD_OUT', soldOut: true });
    expect(resolveStatusAfterSale('PRE_SALE', 0)).toEqual({ status: 'SOLD_OUT', soldOut: true });
  });

  it('keeps the status while units remain', () => {
    expect(resolveStatusAfterSale('ACTIVE', 1)).toEqual({ status: 'ACTIVE', soldOut: false });
    expect(resolveStatusAfterSale('PRE_SALE', 3)).toEqual({ status: 'PRE_SALE', soldOut: false });
  });

  it('never touches a DRAFT or already SOLD_OUT batch', () => {
    expect(resolveStatusAfterSale('DRAFT', 0)).toEqual({ status: 'DRAFT', soldOut: false });
    expect(resolveStatusAfterSale('SOLD_OUT', 0)).toEqual({ status: 'SOLD_OUT', soldOut: false });
  });
});
