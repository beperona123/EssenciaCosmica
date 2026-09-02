import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { db } from '@/prisma/db';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const [orders, products, batches, promotions] = await Promise.all([
    db.orm.public.Order.all(),
    db.orm.public.Product.all(),
    db.orm.public.Batch.all(),
    db.orm.public.Promotion.all(),
  ]);

  const ordersAwaitingPayment = orders.filter((o) => o.status === 'AWAITING_PAYMENT').length;
  const ordersInProduction = orders.filter((o) => o.status === 'PRODUCING').length;
  const ordersToShip = orders.filter((o) => o.status === 'PAYMENT_APPROVED').length;
  const activeProducts = products.length;
  const activeBatches = batches.filter((b) => b.status === 'ACTIVE').length;
  const lowStockBatches = batches.filter(
    (b) => b.status === 'ACTIVE' && b.availableQuantity <= 5
  ).length;
  const activePromotions = promotions.filter((p) => p.isActive).length;

  // Recent orders (last 5)
  const recentOrders = [...orders]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const userIds = [...new Set(recentOrders.map((o) => o.userId))];
  const users = await Promise.all(
    userIds.map((id) => db.orm.public.User.where({ id }).first())
  );
  const userMap = Object.fromEntries(users.filter(Boolean).map((u) => [u!.id, u!.name]));

  const enrichedRecent = recentOrders.map((o) => ({
    ...o,
    customerName: userMap[o.userId] ?? 'Desconhecido',
  }));

  return NextResponse.json(
    {
      metrics: {
        ordersAwaitingPayment,
        ordersInProduction,
        ordersToShip,
        activeProducts,
        activeBatches,
        lowStockBatches,
        activePromotions,
        totalOrders: orders.length,
      },
      recentOrders: enrichedRecent,
    },
    { status: 200 }
  );
});
