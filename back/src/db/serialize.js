import { decimalToNumber, isDecimal } from '../utils/money.js';
function isPlainObject(value) {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function serialize(value) {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === 'object') {
    if (isDecimal(value)) return decimalToNumber(value);
    if (value instanceof Date) return value;
    const out = {};
    for (const [key, nested] of Object.entries(value)) out[key] = serialize(nested);
    return out;
  }
  return value;
}

// Temporary Mongo/Mongoose response compatibility. PostgreSQL UUID `id` is
// authoritative, but any serialized PostgreSQL entity that has an `id` also gets
// `_id` so existing frontend code (including formerly populated relations)
// can continue reading `_id` during Phase 1.
function addLegacyIds(value) {
  if (Array.isArray(value)) return value.map(addLegacyIds);
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const [key, nested] of Object.entries(value)) out[key] = addLegacyIds(nested);
  if (out.id != null && out._id == null) out._id = out.id;
  return out;
}

export function legacy(obj, relationMap = {}) {
  const x = addLegacyIds(serialize(obj));
  if (!x) return x;
  for (const [oldKey, newKey] of Object.entries(relationMap)) {
    if (oldKey !== newKey && x[newKey] !== undefined) {
      x[oldKey] = x[newKey];
      delete x[newKey];
    }
  }
  return x;
}
