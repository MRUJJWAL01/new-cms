import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { legacy } from '../db/serialize.js';

export async function list(req, res) {
  const q = String(req.query.q || '').trim();
  const where = {
    ...(q && { name: { contains: q, mode: 'insensitive' } }),
    ...(req.query.status && { status: req.query.status })
  };
  const categories = await db.category.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { foods: true } } }
  });
  res.json({ success: true, data: { categories: categories.map((x) => ({ ...legacy(x), foodCount: x._count.foods, _count: undefined })) } });
}

export async function getOne(req, res) {
  const category = await db.category.findUnique({ where: { id: req.params.id } });
  if (!category) throw new ApiError(404, 'Category not found');
  res.json({ success: true, data: { category: legacy(category) } });
}

export async function create(req, res) {
  const category = await db.category.create({ data: req.body });
  res.status(201).json({ success: true, message: 'Category created', data: { category: legacy(category) } });
}

export async function update(req, res) {
  if (!await db.category.findUnique({ where: { id: req.params.id } })) throw new ApiError(404, 'Category not found');
  const category = await db.category.update({ where: { id: req.params.id }, data: req.body });
  res.json({ success: true, message: 'Category updated', data: { category: legacy(category) } });
}

export async function remove(req, res) {
  const category = await db.category.findUnique({ where: { id: req.params.id } });
  if (!category) throw new ApiError(404, 'Category not found');

  // Foods are master data referenced by historical order/invoice rows. Keep the
  // category key stable whenever foods exist and deactivate it instead.
  const foodCount = await db.food.count({ where: { categoryId: category.id } });
  if (foodCount) {
    const updated = await db.category.update({ where: { id: category.id }, data: { status: 'INACTIVE' } });
    return res.json({ success: true, message: 'Category deactivated because food records reference it', data: { category: legacy(updated) } });
  }

  await db.category.delete({ where: { id: category.id } });
  res.json({ success: true, message: 'Category deleted' });
}
