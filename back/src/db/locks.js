/** PostgreSQL transaction-scoped locking helpers.
 * All dynamic values are passed through PostgreSQL tagged-template parameters.
 * Keep raw SQL isolated here; never concatenate request data into SQL.
 */
export async function lockInventoryFood(tx, foodId) {
  // Advisory lock also serializes the "inventory row does not exist yet" case.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${foodId}::text))`;
  await tx.$queryRaw`SELECT id FROM "Inventory" WHERE "foodId" = ${foodId}::uuid FOR UPDATE`;
}
export async function lockOrder(tx, orderId) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
}
export async function lockPurchase(tx, purchaseId) {
  await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${purchaseId}::uuid FOR UPDATE`;
}
export async function lockPayment(tx, paymentId) {
  await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId}::uuid FOR UPDATE`;
}
export async function lockIngredientBatch(tx, batchId) {
  await tx.$queryRaw`SELECT id FROM "IngredientBatch" WHERE id = ${batchId}::uuid FOR UPDATE`;
}
