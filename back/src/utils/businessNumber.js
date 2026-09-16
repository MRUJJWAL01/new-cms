/**
 * Concurrency-safe human-readable business numbers.
 * PostgreSQL sequence allocation is atomic across concurrent transactions.
 * Entity UNIQUE constraints remain the final authority for uniqueness.
 */
const PREFIXES = Object.freeze({
  order: 'ORD',
  payment: 'PAY',
  invoice: 'INV',
  purchase: 'PUR',
  production: 'PRD',
  canteen: 'CAN',
  contract: 'CON'
});

export async function nextBusinessNumber(tx, type, now = new Date()) {
  const prefix = PREFIXES[type];
  if (!prefix) throw new TypeError(`Unsupported business number type: ${type}`);

  // Static SQL only. No user-controlled identifiers or values are interpolated.
  const rows = await tx.$queryRaw`SELECT nextval('business_number_seq')::bigint AS n`;
  const sequence = rows[0].n.toString();
  const date = now.toISOString().slice(0, 10).replaceAll('-', '');
  return `${prefix}-${date}-${sequence}`;
}
