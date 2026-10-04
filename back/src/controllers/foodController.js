import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { legacy } from '../db/serialize.js';
import logs from '../config/logger.js';

const include = { category: { select: { id: true, name: true, status: true } } };
const out = (x) => legacy(x, { category: 'category' });

async function requireActiveCategory(id) {
  const category = await db.category.findFirst({ where: { id, status: 'ACTIVE' }, select: { id: true } });
  if (!category) throw new ApiError(400, 'Selected category does not exist or is inactive');
}

export async function list(req, res) {
  logs.info({ status: req.query.status || 'ALL' }, 'Loading food menu items');
  const q = String(req.query.q || '').trim();
  const where = {
    ...(q && { OR: [{ name: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }] }),
    ...(req.query.category && { categoryId: req.query.category }),
    ...(req.query.status && { status: req.query.status })
  };
  const foods = await db.food.findMany({ where, include, orderBy: { createdAt: 'desc' } });
  logs.info({ count: foods.length }, 'Food menu items loaded');
  res.json({ success: true, data: { foods: foods.map(out) } });
}

export async function getOne(req, res) {
  const food = await db.food.findUnique({ where: { id: req.params.id }, include });
  if (!food) throw new ApiError(404, 'Food not found');
  res.json({ success: true, data: { food: out(food) } });
}

export async function create(req, res) {
  const { category, ...data } = req.body;
  await requireActiveCategory(category);
  const food = await db.food.create({ data: { ...data, categoryId: category }, include });
  res.status(201).json({ success: true, message: 'Food created', data: { food: out(food) } });
}

export async function update(req, res) {
  const { category, ...data } = req.body;
  if (category) await requireActiveCategory(category);
  try {
    const food = await db.food.update({ where: { id: req.params.id }, data: { ...data, ...(category && { categoryId: category }) }, include });
    res.json({ success: true, message: 'Food updated', data: { food: out(food) } });
  } catch (error) {
    logs.error({ code: error.code, foodId: req.params.id }, 'Food menu item update failed');
    if (error.code === 'P2025') throw new ApiError(404, 'Food not found');
    throw error;
  }
}

export async function remove(req, res) {
  const food = await db.food.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!food) throw new ApiError(404, 'Food not found');

  const [orderRefs, invoiceRefs, ledgerRefs, dailySaleRefs] = await Promise.all([
    db.orderItem.count({ where: { foodId: food.id } }),
    db.invoiceItem.count({ where: { foodId: food.id } }),
    db.stockLedger.count({ where: { foodId: food.id } }),
    db.dailySaleEntry.count({ where: { foodId: food.id } })
  ]);
  if (orderRefs || invoiceRefs || ledgerRefs || dailySaleRefs) {
    logs.info({ foodId: food.id, dailySaleRefs }, 'Deactivating referenced food menu item');
    const updated = await db.food.update({ where: { id: food.id }, data: { status: 'INACTIVE' }, include });
    return res.json({ success: true, message: 'Food deactivated because historical records reference it', data: { food: out(updated) } });
  }

  // Inventory is operational state, not historical data. It must be removed
  // explicitly before the Food because the FK intentionally does not cascade.
  await db.$transaction(async (tx) => {
    await tx.inventory.deleteMany({ where: { foodId: food.id } });
    await tx.food.delete({ where: { id: food.id } });
  });
  logs.info({ foodId: food.id }, 'Food menu item deleted');
  res.json({ success: true, message: 'Food deleted' });
}
