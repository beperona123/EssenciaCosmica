import { NotFoundError, ValidationError } from '@/lib/errors';

const mockDb = {
  orm: {
    public: {
      AdminTask: { where: jest.fn(), create: jest.fn(), orderBy: jest.fn() },
    },
  },
  // `raise` reads and writes inside one transaction under an advisory lock: the transaction runs on the same mocks.
  raw: { sql: jest.fn() },
  transaction: jest.fn(),
};
const mockExecute = jest.fn();
jest.mock('@/prisma/db', () => ({ db: mockDb }));

import { AdminTaskService } from './admin-task.service';

function whereChain(result: unknown) {
  const first = jest.fn().mockResolvedValue(result);
  const update = jest.fn().mockResolvedValue(result);
  const all = jest.fn().mockResolvedValue(Array.isArray(result) ? result : [result].filter(Boolean));
  mockDb.orm.public.AdminTask.where.mockReturnValue({ first, update, all });
  return { first, update, all };
}

describe('AdminTaskService', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockDb.raw.sql.mockReturnValue({ affectedCount: () => ({ build: () => 'lock-plan' }) });
    mockDb.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({ orm: mockDb.orm, execute: mockExecute }),
    );
  });

  describe('raise', () => {
    it('creates a new open task with the given links when none exists yet', async () => {
      whereChain(null);
      mockDb.orm.public.AdminTask.create.mockResolvedValue({ id: 'task-1', status: 'OPEN' });

      const task = await AdminTaskService.raise('WALLET_LOW_BALANCE', {
        orderId: 'order-1',
        title: 'Saldo insuficiente na carteira SuperFrete',
        detail: 'Saldo: R$ 10,00',
      });

      expect(mockDb.orm.public.AdminTask.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'WALLET_LOW_BALANCE',
          status: 'OPEN',
          orderId: 'order-1',
          shipmentId: null,
          fiscalDocumentId: null,
          title: 'Saldo insuficiente na carteira SuperFrete',
          detail: 'Saldo: R$ 10,00',
        }),
      );
      expect(task.id).toBe('task-1');
    });

    it('updates the existing open task for the same target instead of creating a duplicate', async () => {
      const { update } = whereChain({ id: 'task-1', status: 'OPEN', orderId: 'order-1', shipmentId: null, fiscalDocumentId: null });

      await AdminTaskService.raise('WALLET_LOW_BALANCE', {
        orderId: 'order-1',
        title: 'Saldo insuficiente na carteira SuperFrete',
        detail: 'Saldo: R$ 5,00',
      });

      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ detail: 'Saldo: R$ 5,00' }),
      );
    });

    it('coalesces by shipmentId when both orderId and shipmentId are given', async () => {
      whereChain({ id: 'task-1', status: 'OPEN' });

      await AdminTaskService.raise('PACKAGING_NOT_CONFIRMED', {
        orderId: 'order-1',
        shipmentId: 'shipment-1',
        title: 'Embalagem não confirmada',
      });

      expect(mockDb.orm.public.AdminTask.where).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'PACKAGING_NOT_CONFIRMED', status: 'OPEN', shipmentId: 'shipment-1' }),
      );
    });

    it('throws ValidationError when no target is given', async () => {
      await expect(
        AdminTaskService.raise('SHIPMENT_EXCEPTION', { title: 'Sem alvo' }),
      ).rejects.toThrow(ValidationError);
      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
    });
  });

  describe('resolve', () => {
    it('sets status RESOLVED with the acting admin and a timestamp', async () => {
      whereChain({ id: 'task-1', status: 'OPEN' });
      const { update } = whereChain({ id: 'task-1', status: 'RESOLVED' });

      const task = await AdminTaskService.resolve('task-1', 'admin-1');

      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'RESOLVED', resolvedByUserId: 'admin-1' }),
      );
      expect(task.status).toBe('RESOLVED');
    });

    it('throws NotFoundError for a missing task', async () => {
      whereChain(null);
      await expect(AdminTaskService.resolve('missing', 'admin-1')).rejects.toThrow(NotFoundError);
    });
  });

  describe('dismiss', () => {
    it('sets status DISMISSED with the acting admin and a timestamp', async () => {
      whereChain({ id: 'task-1', status: 'OPEN' });
      const { update } = whereChain({ id: 'task-1', status: 'DISMISSED' });

      const task = await AdminTaskService.dismiss('task-1', 'admin-1');

      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'DISMISSED', resolvedByUserId: 'admin-1' }),
      );
      expect(task.status).toBe('DISMISSED');
    });
  });

  describe('list', () => {
    it('filters by status and type and paginates newest first', async () => {
      // Pre-sorted newest-first, as the mocked `.orderBy((t) => t.createdAt.desc())` would
      // return from the real ORM — the mock below just returns rows as given.
      const rows = [
        { id: 'c', type: 'LABEL_CAP_REACHED', status: 'OPEN', createdAt: new Date('2026-01-04') },
        { id: 'b', type: 'WALLET_LOW_BALANCE', status: 'OPEN', createdAt: new Date('2026-01-03') },
        { id: 'a', type: 'WALLET_LOW_BALANCE', status: 'OPEN', createdAt: new Date('2026-01-02') },
      ];
      mockDb.orm.public.AdminTask.orderBy.mockReturnValue({ all: jest.fn().mockResolvedValue(rows) });

      const result = await AdminTaskService.list({ status: 'OPEN', type: 'WALLET_LOW_BALANCE', page: 1, limit: 20 });

      expect(result.data.map((t) => t.id)).toEqual(['b', 'a']);
      expect(result.total).toBe(2);
    });
  });
});
