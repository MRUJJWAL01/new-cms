import { readFileSync } from 'node:fs';
import Decimal from 'decimal.js';
import logs from '../config/logger.js';
import { currentCanteenId } from './canteenScope.js';

// Static allowlist: request values can never become SQL identifiers.
const models = JSON.parse(readFileSync(new URL('./models.json', import.meta.url), 'utf8'));
const quote = value => '"' + value.replaceAll('"', '""') + '"';
const key = name => name[0].toLowerCase() + name.slice(1);
const parameter = value => Decimal.isDecimal(value) ? value.toString() : value;
const notFound = () => Object.assign(new Error('Record not found'), { code: 'P2025' });

export function createRepository(connection, inTransaction = false) {
  const db = {};
  const filters = {};
  async function query(sql, values = []) {
    try {
      const result = await connection.query(sql, values.map(parameter));
      logs.info({ operation: sql.split(' ')[0], rows: result.rowCount }, 'Database operation completed');
      return result;
    } catch (error) {
     logs.error(
  {
    code: error.code,
    message: error.message,
    detail: error.detail,
    table: error.table,
    column: error.column,
    constraint: error.constraint,
  },
  'Database operation failed'
);
      // Retain the existing controller error contract without exposing SQL.
      const codes = { '23505': 'P2002', '23503': 'P2003', '23502': 'P2011', '23514': 'P2006', '22P02': 'P2006', '22001': 'P2000', '22003': 'P2006', '22007': 'P2006' };
      if (codes[error.code]) error.code = codes[error.code];
      throw error;
    }
  }
  db.$queryRaw = async (strings, ...values) => {
    if (!Array.isArray(strings) || !strings.raw) throw new TypeError('Use a SQL tagged template');
    return (await query(strings.reduce((sql, part, i) => sql + (i ? '$' + i : '') + part, ''), values)).rows;
  };
  // Some reporting statements need a fixed, server-owned SQL string with optional
  // static clauses. Keep values separate so request data is always parameterized.
  db.$queryRawSql = async (sql, values = []) => {
    if (typeof sql !== 'string' || !Array.isArray(values)) throw new TypeError('Use a SQL string with a values array');
    return (await query(sql, values)).rows;
  };
  db.$transaction = async callback => {
    if (typeof callback !== 'function') throw new TypeError('Transaction callback required');
    if (inTransaction) return callback(db);
    const client = await connection.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(createRepository(client, true));
      await client.query('COMMIT');
      logs.info('Database transaction committed');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { logs.error('Database rollback failed'); }
      logs.error({ code: error.code }, 'Database transaction rolled back');
      throw error;
    } finally { client.release(); }
  };

  for (const [name, fields] of Object.entries(models)) {
    const scoped = Boolean(fields.canteenId) && name !== 'SupplierCanteen';
    const scopeWhere = (where = {}) => { const id=currentCanteenId(); return scoped && id ? { AND:[where||{}, name==='Supplier'?{assignments:{canteenId:id}}:{canteenId:id}] } : (where||{}); };
    const scopeData = (data = {}) => { const id=currentCanteenId(); return scoped && id ? {...data,canteenId:id} : data; };
    const table = quote(name);
    const column = field => {
      if (!fields[field] || fields[field].relation) throw new TypeError('Unknown field for ' + name);
      return quote(fields[field].column);
    };
    const bind = (values, value) => { values.push(value); return '$' + values.length; };
    function whereSQL(where = {}, values) {
      const parts = [];
      for (const [field, value] of Object.entries(where)) {
        if (value === undefined) continue;
        if (['OR', 'AND', 'NOT'].includes(field)) {
          const list = Array.isArray(value) ? value : [value];
          const clauses = list.map(x => '(' + whereSQL(x, values) + ')');
          parts.push(field === 'NOT' ? 'NOT (' + (clauses.join(' OR ') || 'FALSE') + ')' : '(' + (clauses.join(' ' + field + ' ') || (field === 'OR' ? 'FALSE' : 'TRUE')) + ')');
          continue;
        }
        if (!fields[field] && field === 'recipeId_ingredientId') { parts.push(whereSQL(value, values)); continue; }
        if (fields[field]?.relation) {
          const meta = fields[field], target = models[meta.type];
          if(name==='Canteen'&&field==='suppliers'){
            parts.push('EXISTS (SELECT 1 FROM "SupplierCanteen" JOIN "Supplier" ON "Supplier".id="SupplierCanteen"."supplierId" WHERE "SupplierCanteen"."canteenId"="Canteen".id AND '+filters.Supplier(value,values)+')');
            continue;
          }
          parts.push('EXISTS (SELECT 1 FROM ' + quote(meta.type) + ' WHERE ' + quote(meta.type) + '.' + quote(target[meta.to].column) + ' = ' + table + '.' + column(meta.from) + ' AND ' + filters[meta.type](value, values) + ')');
          continue;
        }
        const ref = table + '.' + column(field);
        if (value === null) { parts.push(ref + ' IS NULL'); continue; }
        if (typeof value !== 'object' || value instanceof Date || Decimal.isDecimal(value) || Array.isArray(value)) {
          parts.push(ref + ' = ' + bind(values, value)); continue;
        }
        for (const [op, operand] of Object.entries(value)) {
          if (op === 'mode') continue;
          if (op === 'not' && operand === null) { parts.push(ref + ' IS NOT NULL'); continue; }
          if (op === 'in' || op === 'notIn') {
            parts.push(operand.length ? ref + (op === 'in' ? ' IN (' : ' NOT IN (') + operand.map(x => bind(values, x)).join(',') + ')' : op === 'in' ? 'FALSE' : 'TRUE');
            continue;
          }
          if (op === 'contains') {
            const escaped = String(operand).replace(/[\\%_]/g, '\\$&');
            parts.push(ref + (value.mode === 'insensitive' ? ' ILIKE ' : ' LIKE ') + bind(values, '%' + escaped + '%')); continue;
          }
          const operators = { equals: '=', not: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
          if (!operators[op]) throw new TypeError('Unsupported filter operator');
          parts.push(ref + ' ' + operators[op] + ' ' + bind(values, operand));
        }
      }
      return parts.join(' AND ') || 'TRUE';
    }
    filters[name] = whereSQL;
    function decode(row) {
      return Object.fromEntries(Object.entries(fields).filter(([,f])=>!f.relation).map(([f,meta])=>[f,row[meta.column]]));
    }
    async function shape(row, args = {}) {
      if (!row) return null;
      const result = args.select ? {} : { ...row };
      for (const [field, options] of Object.entries(args.select || args.include || {})) {
        if (!options) continue;
        if (field === '_count') {
          result._count = {};
          for (const rel of Object.keys(options.select)) {
            const meta = fields[rel];
            result._count[rel] = await db[key(meta.type)].count({ where: name==='Canteen'&&rel==='suppliers'?{assignments:{canteenId:row.id}}:{ [meta.to]: row[meta.from] } });
          }
        } else if (fields[field]?.relation) {
          const meta = fields[field];
          const nested = options === true ? {} : options;
          result[field] = row[meta.from] == null ? (meta.list ? [] : null) : await db[key(meta.type)][meta.list ? 'findMany' : 'findFirst']({ ...nested, where: { AND: [nested.where || {}, name==='Canteen'&&field==='suppliers'?{assignments:{canteenId:row.id}}:{ [meta.to]: row[meta.from] }] } });
        } else { column(field); result[field] = row[field]; }
      }
      return result;
    }
    const repo = {};
    repo.findMany = async (args = {}) => {
      const values = [];
      let sql = 'SELECT * FROM ' + table + ' WHERE ' + whereSQL(scopeWhere(args.where), values);
      if (args.orderBy) {
        const orders = Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy];
        sql += ' ORDER BY ' + orders.flatMap(order => Object.entries(order).map(([field, dir]) => {
          const sort = typeof dir === 'object' ? dir.sort : dir;
          if (!['asc','desc'].includes(sort)) throw new TypeError('Invalid sort');
          let clause = column(field) + ' ' + sort.toUpperCase();
          if (dir.nulls) {
            if (!['first','last'].includes(dir.nulls)) throw new TypeError('Invalid null sort');
            clause += ' NULLS ' + dir.nulls.toUpperCase();
          }
          return clause;
        })).join(',');
      }
      for (const [option, clause] of [['take',' LIMIT '],['skip',' OFFSET ']]) if (args[option] !== undefined) {
        if (!Number.isInteger(args[option]) || args[option] < 0) throw new TypeError('Invalid pagination');
        sql += clause + bind(values, args[option]);
      }
      const rows = (await query(sql, values)).rows;
      return Promise.all(rows.map(row => shape(decode(row), args)));
    };
    repo.findFirst = async (args = {}) => (await repo.findMany({ ...args, take: 1 }))[0] || null;
    repo.findUnique = repo.findFirst;
    repo.count = async (args = {}) => {
      const values = [];
      return (await query('SELECT count(*)::int AS count FROM ' + table + ' WHERE ' + whereSQL(scopeWhere(args.where), values), values)).rows[0].count;
    };
    repo.aggregate = async (args = {}) => {
      const values = [], wanted = Object.keys(args._sum || {});
      const row = (await query('SELECT ' + wanted.map(f => 'sum(' + column(f) + ') AS ' + column(f)).join(',') + ' FROM ' + table + ' WHERE ' + whereSQL(scopeWhere(args.where), values), values)).rows[0];
      return { _sum: Object.fromEntries(wanted.map(f=>[f,row[fields[f].column]])) };
    };
    repo.create = async (args) => {
      const nested = Object.entries(scopeData(args.data)).filter(([f])=>fields[f]?.relation);
      if (nested.length && !inTransaction) return db.$transaction(tx=>tx[key(name)].create(args));
      const values = [], data = Object.entries(scopeData(args.data)).filter(([f,v])=>v !== undefined && !fields[f]?.relation);
      const sql = data.length ? ' (' + data.map(([f])=>column(f)).join(',') + ') VALUES (' + data.map(([,v])=>bind(values,v)).join(',') + ')' : ' DEFAULT VALUES';
      const row = decode((await query('INSERT INTO ' + table + sql + ' RETURNING *', values)).rows[0]);
      for (const [field, operation] of nested) {
        const meta = fields[field];
        if (!meta.reverse || !operation.create) throw new TypeError('Unsupported nested write');
        for (const child of Array.isArray(operation.create) ? operation.create : [operation.create]) await db[key(meta.type)].create({ data: { ...child, [meta.to]: row[meta.from] } });
      }
      return shape(row, args);
    };
    repo.createMany = async args => {
      if (!inTransaction) return db.$transaction(tx=>tx[key(name)].createMany(args));
      for (const data of args.data) await repo.create({ data });
      return { count: args.data.length };
    };
    async function update(args, many) {
      const values = [], data = { ...scopeData(args.data) };
      if (fields.updatedAt) data.updatedAt = new Date();
      const assignments = Object.entries(data).filter(([,v])=>v !== undefined).map(([f,v])=> {
        const col = column(f);
        if (v && typeof v === 'object' && 'increment' in v) return col + ' = ' + col + ' + ' + bind(values,v.increment);
        return col + ' = ' + bind(values,v);
      });
      if (!assignments.length) {
        const row = await repo.findFirst(args);
        if (!row && !many) throw notFound();
        return many ? { count: await repo.count(args) } : row;
      }
      const result = await query('UPDATE ' + table + ' SET ' + assignments.join(',') + ' WHERE ' + whereSQL(scopeWhere(args.where),values) + ' RETURNING *',values);
      if (many) return { count: result.rowCount };
      if (!result.rows[0]) throw notFound();
      return shape(decode(result.rows[0]),args);
    }
    repo.update = args => update(args,false);
    repo.updateMany = args => update(args,true);
    repo.upsert = async args => {
      if (!inTransaction) return db.$transaction(tx=>tx[key(name)].upsert(args));
      await query('SELECT pg_advisory_xact_lock(hashtext($1))',[name + ':' + JSON.stringify(args.where)]);
      return await repo.findFirst({where:args.where}) ? repo.update({...args,data:args.update}) : repo.create({...args,data:args.create});
    };
    async function remove(args = {}, many) {
      const values = [];
      const result = await query('DELETE FROM ' + table + ' WHERE ' + whereSQL(scopeWhere(args.where),values) + ' RETURNING *',values);
      if (many) return {count:result.rowCount};
      if (!result.rows[0]) throw notFound();
      return shape(decode(result.rows[0]),args);
    }
    repo.delete = args=>remove(args,false);
    repo.deleteMany = args=>remove(args,true);
    db[key(name)] = repo;
  }
  return db;
}
