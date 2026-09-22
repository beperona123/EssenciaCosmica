import crypto from 'crypto';
import { db } from '@/prisma/db';

describe('ConsentLog Integration', () => {
  let userId: string;

  beforeEach(async () => {
    // Rely on setup.ts or do manual delete if needed
    const user = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      name: 'Consent User',
      email: `consent${Date.now()}@test.com`,
      phone: '11999999999',
      cpf: Math.floor(Math.random() * 100000000000).toString().padStart(11, '0'),
      updatedAt: new Date(),
    });
    userId = user.id;
  });

  describe('ConsentLog Creation', () => {
    it('should create a ConsentLog row and multiple rows leave older ones intact', async () => {
      const first = await db.orm.public.ConsentLog.create({
        userId,
        categories: { analytics: true },
        policyVersion: '1.0',
        ipAddress: '127.0.0.1',
        userAgent: 'Jest'
      });
      
      expect(first.id).toBeDefined();
      expect(first.userId).toBe(userId);
      
      const second = await db.orm.public.ConsentLog.create({
        userId,
        categories: { analytics: false },
        policyVersion: '1.1',
        ipAddress: '127.0.0.1',
        userAgent: 'Jest'
      });
      
      expect(second.id).toBeDefined();
      
      const all = await db.orm.public.ConsentLog.where({ userId }).orderBy((f) => f.createdAt.desc()).all();
      expect(all).toHaveLength(2);
      expect(all[0].id).toBe(second.id);
      expect(all[1].id).toBe(first.id);
    });
  });
});
