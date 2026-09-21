import { db } from '@/prisma/db';
import { z } from 'zod';
import { Result, ok, err } from '@/lib/result';
import { ApplicationError } from '@/lib/errors';

export class ConsentError extends ApplicationError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'CONSENT_ERROR', 400, details);
  }
}

import { ConsentCategoriesSchema, ConsentCategories } from '@/features/consent/consent.schema';

const DEFAULT_CONSENT: ConsentCategories = {
  analytics: false,
};

const CURRENT_POLICY_VERSION = '1.0';

export class ConsentService {
  /**
   * Resolves current consent given a user ID (reads DB)
   */
  static async getConsent(userId: string): Promise<ConsentCategories> {
    const latest = await db.orm.public.ConsentLog
      .where({ userId })
      .orderBy((f) => f.createdAt.desc())
      .first();

    if (!latest) {
      return DEFAULT_CONSENT;
    }

    try {
      return ConsentCategoriesSchema.parse(latest.categories);
    } catch {
      return DEFAULT_CONSENT;
    }
  }

  /**
   * Records a new consent choice (append-only)
   */
  static async updateConsent(
    userId: string,
    categories: unknown,
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<Result<void, ConsentError>> {
    const parseResult = ConsentCategoriesSchema.safeParse(categories);
    
    if (!parseResult.success) {
      return err(new ConsentError('Categorias de consentimento inválidas', { issues: parseResult.error.issues }));
    }

    await db.orm.public.ConsentLog.create({
      userId,
      categories: parseResult.data,
      policyVersion: CURRENT_POLICY_VERSION,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(undefined);
  }
}
