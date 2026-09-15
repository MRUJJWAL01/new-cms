import Decimal from 'decimal.js';

// Authoritative monetary calculations stay in Decimal until the API
// serialization boundary. Never use parseFloat/Number for stored money math.
export const money = (value = 0) => new Decimal(value ?? 0);
export const dec = money;
export const add = (a, b) => money(a).add(money(b));
export const sub = (a, b) => money(a).sub(money(b));
export const mul = (a, b) => money(a).mul(money(b));
export const eq = (a, b) => money(a).equals(money(b));

// Existing frontend contracts expect JSON numbers. Conversion happens only
// after all authoritative Decimal calculations/database writes are complete.
export const decimalToNumber = (value) => Number(value?.toString?.() ?? value ?? 0);
export const isDecimal = (value) => Boolean(value && typeof value === 'object' && value.constructor?.name === 'Decimal');
