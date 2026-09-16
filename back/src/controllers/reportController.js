import { db } from '../config/db.js';
import { serialize, legacy } from '../db/serialize.js';
import { ApiError } from '../utils/apiError.js';

function range(req) {
  const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * 86400000);
  const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999Z`) : new Date();
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new ApiError(400, 'Invalid report date range');
  if (from > to) throw new ApiError(400, '`from` must be before `to`');
  return { from, to };
}

export async function dashboard(req, res) {
  const { from, to } = range(req);
  const createdAt = { gte: from, lte: to };
  const [orders, completed, cancelled, foods, members, low, revenue, purchases] = await Promise.all([
    db.order.count({ where: { createdAt, canteenId:req.canteenId } }),
    db.order.count({ where: { createdAt, canteenId:req.canteenId, status: 'COMPLETED' } }),
    db.order.count({ where: { createdAt, canteenId:req.canteenId, status: 'CANCELLED' } }),
    db.food.count({ where: { status: 'ACTIVE' } }),
    db.user.count({ where: { role: 'MEMBER', status: 'ACTIVE' } }),
    db.$queryRaw`SELECT count(*)::int AS count FROM "Inventory" WHERE "canteenId"=${req.canteenId}::uuid AND quantity <= "reorderLevel"`,
    db.order.aggregate({ _sum: { total: true }, where: { createdAt, canteenId:req.canteenId, status: { not: 'CANCELLED' } } }),
    db.purchase.aggregate({ _sum: { total: true }, where: { createdAt, canteenId:req.canteenId } }),
  ]);

  res.json({ success: true, data: serialize({
    from, to,
    summary: {
      orders, completed, cancelled, activeFoods: foods, members,
      lowStock: low[0]?.count || 0,
      revenue: revenue._sum.total || 0,
      purchases: purchases._sum.total || 0,
    },
  }) });
}

export async function sales(req, res) {
  const { from, to } = range(req);
  const rows = await db.$queryRaw`
    SELECT to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD') AS _id,
           count(*)::int AS orders,
           COALESCE(sum(total), 0) AS revenue,
           COALESCE(sum(tax), 0) AS tax,
           COALESCE(sum(discount), 0) AS discount
    FROM "Order"
    WHERE "canteenId"=${req.canteenId}::uuid AND status <> 'CANCELLED' AND "createdAt" BETWEEN ${from} AND ${to}
    GROUP BY 1 ORDER BY 1`;
  res.json({ success: true, data: serialize({ from, to, rows }) });
}

export async function topFoods(req, res) {
  const { from, to } = range(req);
  const rows = await db.$queryRaw`
    SELECT oi."foodId" AS _id, min(oi.name) AS name,
           sum(oi.quantity)::int AS quantity, COALESCE(sum(oi.total), 0) AS sales
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    WHERE o."canteenId"=${req.canteenId}::uuid AND o.status <> 'CANCELLED' AND o."createdAt" BETWEEN ${from} AND ${to}
    GROUP BY oi."foodId" ORDER BY quantity DESC LIMIT 10`;
  res.json({ success: true, data: { from, to, foods: serialize(rows) } });
}

export async function inventory(req, res) {
  // Keep the existing response shape, but let PostgreSQL perform valuation and
  // low-stock classification instead of loading rows and aggregating in Node.
  const [items, totals] = await Promise.all([
    db.$queryRaw`
      SELECT i.id, i."foodId", i.quantity, i.unit, i."reorderLevel",
             i."lastUpdatedById", i."updatedAtStock", i."createdAt", i."updatedAt",
             jsonb_build_object('id', f.id, '_id', f.id, 'name', f.name, 'price', f.price) AS food,
             (i.quantity <= i."reorderLevel") AS "isLowStock"
      FROM "Inventory" i
      JOIN "Food" f ON f.id = i."foodId"
      WHERE i."canteenId"=${req.canteenId}::uuid
      ORDER BY i.quantity ASC`,
    db.$queryRaw`
      SELECT COALESCE(sum(i.quantity), 0) AS "totalUnits",
             COALESCE(sum(i.quantity * f.price), 0) AS "stockValue",
             count(*) FILTER (WHERE i.quantity <= i."reorderLevel")::int AS "lowStockCount"
      FROM "Inventory" i JOIN "Food" f ON f.id = i."foodId" WHERE i."canteenId"=${req.canteenId}::uuid`,
  ]);

  const rows = serialize(items).map((row) => legacy(row, { food: 'food' }));
  const lowStock = rows.filter((row) => row.isLowStock).map(({ isLowStock, ...row }) => row);
  const cleanRows = rows.map(({ isLowStock, ...row }) => row);
  const aggregate = totals[0] || {};

  res.json({ success: true, data: serialize({
    rows: cleanRows,
    lowStock,
    totalUnits: aggregate.totalUnits || 0,
    stockValue: aggregate.stockValue || 0,
  }) });
}
