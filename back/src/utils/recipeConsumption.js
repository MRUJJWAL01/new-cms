import Decimal from 'decimal.js';
import { ApiError } from './apiError.js';
import { convertUnit } from './unitConversion.js';
import { lockIngredientBatch } from '../db/locks.js';

const D = (value) => new Decimal(value ?? 0);

/**
 * Consume recipe ingredients for an order inside the caller's PostgreSQL transaction.
 * Returns false when the food has no active recipe so the caller can fall back to
 * finished-food inventory, matching the original MongoDB workflow.
 */
export async function consumeRecipeForOrder({ tx, foodId, orderId, orderNo, quantity, userId, canteenId }) {
  const recipe = await tx.recipe.findFirst({
    where: { foodId, active: true },
    include: { ingredients: { include: { ingredient: true } } },
  });
  if (!recipe || !recipe.ingredients.length) return false;

  const planned = [];
  for (const line of recipe.ingredients) {
    const ingredient = line.ingredient;
    if (!ingredient.active) throw new ApiError(409, 'Recipe contains inactive ingredient');

    const required = D(convertUnit(
      (Number(line.quantity) / Number(recipe.yieldQuantity)) * Number(quantity) *
        (1 + Number(line.wastePercent) / 100),
      line.unit,
      ingredient.baseUnit,
    ));
    let remaining = required;

    // FEFO first; receivedAt is the FIFO tie-breaker. Non-expiring stock is last.
    const batches = await tx.ingredientBatch.findMany({
      where: { ingredientId: ingredient.id, canteenId, active: true, quantity: { gt: 0 } },
      orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { receivedAt: 'asc' }],
    });

    for (const batch of batches) {
      if (remaining.lte(0)) break;
      await lockIngredientBatch(tx, batch.id);
      const fresh = await tx.ingredientBatch.findUnique({ where: { id: batch.id } });
      if (!fresh?.active || D(fresh.quantity).lte(0)) continue;

      const take = Decimal.min(D(fresh.quantity), remaining);
      const next = D(fresh.quantity).sub(take);
      await tx.ingredientBatch.update({
        where: { id: batch.id },
        data: { quantity: next, active: next.gt(0) },
      });
      await tx.ingredientLedger.create({
        data: {
          ingredientId: ingredient.id,
          batchId: batch.id,
          type: 'SALE_CONSUMPTION',
          quantity: take.neg(),
          unit: ingredient.baseUnit,
          balanceAfter: next,
          referenceType: 'ORDER',
          referenceId: orderId,
          note: `Order ${orderNo}`,
          createdById: userId,
          canteenId,
        },
      });
      planned.push({ ingredientId: ingredient.id, batchId: batch.id, quantity: take, unit: ingredient.baseUnit });
      remaining = remaining.sub(take);
    }
    if (remaining.gt(0)) throw new ApiError(409, `Insufficient ingredient stock for ${ingredient.name}`);
  }
  return planned;
}

/** Restore only the original SALE_CONSUMPTION rows; RETURN rows are never re-read. */
export async function reverseOrderRecipe({ tx, orderId, orderNo, userId, canteenId }) {
  const entries = await tx.ingredientLedger.findMany({
    where: { referenceType: 'ORDER', referenceId: orderId, type: 'SALE_CONSUMPTION', canteenId },
    orderBy: { createdAt: 'asc' },
  });
  for (const entry of entries) {
    if (!entry.batchId) continue;
    await lockIngredientBatch(tx, entry.batchId);
    const batch = await tx.ingredientBatch.findUnique({ where: { id: entry.batchId } });
    if (!batch) continue;
    const returned = D(entry.quantity).abs();
    const next = D(batch.quantity).add(returned);
    await tx.ingredientBatch.update({ where: { id: batch.id }, data: { quantity: next, active: true } });
    await tx.ingredientLedger.create({
      data: {
        ingredientId: entry.ingredientId,
        batchId: batch.id,
        type: 'RETURN',
        quantity: returned,
        unit: entry.unit,
        balanceAfter: next,
        referenceType: 'ORDER',
        referenceId: orderId,
        note: `Cancelled ${orderNo}`,
        createdById: userId,
        canteenId,
      },
    });
  }
  return entries.length;
}
