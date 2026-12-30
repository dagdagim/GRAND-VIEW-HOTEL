import { count, eq, getTableColumns, getTableName, sql, sum } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { Document, MongoClient, ObjectId } from 'mongodb';
import * as t from '../db/index.js';
import { db, pool, transaction } from '../db/index.js';
import { DEFAULT_SETTINGS } from '../services/settingsService.js';
import { hotelDay } from '../utils/hotelTime.js';
import { round2 } from '../utils/pricing.js';

/*
 * Copies the hotel's data from MongoDB (MONGODB_URI) to an empty PostgreSQL database (DATABASE_URL).
 * MongoDB is only read. Every record keeps its id. Either everything is copied or nothing.
 *
 *   npm run db:copy-from-mongo -- --check                only look for problems, write nothing
 *   npm run db:copy-from-mongo                           copy
 *   npm run db:copy-from-mongo -- --leave-out-broken     copy, without records whose guest, room or
 *                                                        booking no longer exists (they are listed)
 *
 * Stop taking bookings while it runs: what is added to MongoDB after that is not copied.
 */

type Row = Record<string, any>;

interface Step {
  collection: string;
  table: PgTable;
  /** A list inside each document that has its own table now, and the column that points back. */
  list?: { field: string; table: PgTable; parent: string; fill: (item: Row, parent: Row) => Row };
  /** Give old documents what the app used to add when it read them. */
  fill?: (doc: Row) => Row;
  /** Columns that point to a table copied later; they are set at the end. */
  later?: string[];
}

/** In the order in which records may point to each other. */
const STEPS: Step[] = [
  { collection: 'users', table: t.users },
  {
    collection: 'hotelsettings',
    table: t.hotelSettings,
    fill: (doc) => {
      const filled: Row = { ...DEFAULT_SETTINGS, ...doc };
      for (const section of ['address', 'contact', 'operational', 'cancellation', 'finance'] as const) {
        filled[section] = { ...DEFAULT_SETTINGS[section], ...doc[section] };
      }
      return filled;
    }
  },
  { collection: 'roomtypes', table: t.roomTypes },
  { collection: 'rooms', table: t.rooms, later: ['currentStayId', 'currentReservationId'] },
  { collection: 'guests', table: t.guests },
  {
    collection: 'reservations',
    table: t.reservations,
    fill: (doc) => ({ ...doc, pricing: { discount: 0, paidAmount: 0, tax: 0, serviceCharge: 0, ...doc.pricing } })
  },
  {
    collection: 'stays',
    table: t.stays,
    list: { field: 'roomHistory', table: t.stayRooms, parent: 'stayId', fill: (item, stay) => ({ from: stay.checkInTime, ...item }) }
  },
  {
    collection: 'folios',
    table: t.folios,
    list: { field: 'items', table: t.folioItems, parent: 'folioId', fill: (item, folio) => ({ date: folio.createdAt, ...item }) }
  },
  { collection: 'payments', table: t.payments },
  { collection: 'refunds', table: t.refunds },
  { collection: 'cashiershifts', table: t.cashierShifts },
  { collection: 'nightaudits', table: t.nightAudits },
  { collection: 'guestservicerequests', table: t.guestServiceRequests, later: ['housekeepingTaskId'] },
  { collection: 'housekeepingtasks', table: t.housekeepingTasks },
  { collection: 'maintenancetickets', table: t.maintenanceTickets },
  { collection: 'restaurantcategories', table: t.restaurantCategories },
  { collection: 'menuitems', table: t.menuItems },
  { collection: 'restauranttables', table: t.restaurantTables, later: ['currentOrderId'] },
  {
    collection: 'restaurantorders',
    table: t.restaurantOrders,
    list: { field: 'items', table: t.orderItems, parent: 'orderId', fill: (item) => item }
  },
  { collection: 'auditlogs', table: t.auditLogs },
  { collection: 'notifications', table: t.notifications, fill: (doc) => ({ targetRoles: ['HOTEL_MANAGER', 'RECEPTIONIST'], ...doc }) }
];

/** The column keys that point to another table, with the name of that table. */
const referencesOf = (table: PgTable): Map<string, string> => {
  const keys = new Map(Object.entries(getTableColumns(table)).map(([key, column]) => [column, key]));
  return new Map(
    getTableConfig(table).foreignKeys.map((foreignKey) => {
      const { columns, foreignTable } = foreignKey.reference();
      return [keys.get(columns[0] as any)!, getTableName(foreignTable)];
    })
  );
};

/** ObjectIds become text, also deep inside free-form values. */
const plain = (value: any): any => {
  if (value instanceof ObjectId) return value.toHexString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
  }
  return value;
};

const rowsByTable = new Map<string, Row[]>();
const idsByTable = new Map<string, Set<string>>();
const problems: string[] = [];
const broken: string[] = [];
const cleared: string[] = [];

/** The easiest way for a person to recognise a record. */
const labelOf = (doc: Row): string =>
  doc.bookingNumber || doc.folioNumber || doc.transactionId || doc.orderNumber || doc.requestNumber || doc.taskNumber || doc.ticketNumber || doc.roomNumber || String(doc._id);

/** Turn one document into a row. Returns nothing when something it cannot do without is gone. */
const toRow = (doc: Row, table: PgTable, place: string, given: Row = {}): Row | undefined => {
  const references = referencesOf(table);
  const row: Row = {};
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    if (column.generated || key === 'line') continue;
    if (key in given) {
      row[key] = given[key];
      continue;
    }
    // A reference was called "guest" and is now called "guestId"
    const target = references.get(key);
    let value = plain(doc[target ? key.replace(/Id$/, '') : key]);

    if (target && value) {
      const known = idsByTable.get(target);
      if (known && !known.has(value)) {
        if (column.notNull) {
          broken.push(`${place}: its ${key.replace(/Id$/, '')} no longer exists`);
          return undefined;
        }
        cleared.push(`${place}: ${key.replace(/Id$/, '')}`);
        value = null;
      }
    }
    if (value === undefined || value === null) {
      if (key === 'createdAt') value = (doc._id as ObjectId).getTimestamp();
      else if (column.notNull && !column.hasDefault) problems.push(`${place}: ${key} is missing`);
      else if (!column.notNull) value = null;
      row[key] = value ?? (column.notNull ? undefined : null);
      continue;
    }

    if (column.columnType === 'PgDate') value = hotelDay(new Date(value));
    else if (column.dataType === 'date') value = new Date(value);
    else if (column.columnType === 'PgInteger') value = Math.round(Number(value));
    else if (column.dataType === 'number') value = round2(Number(value));
    else if (column.dataType === 'string') value = String(value);
    if (Number.isNaN(value instanceof Date ? value.getTime() : value)) problems.push(`${place}: ${key} is not valid`);
    if (column.enumValues?.length && !column.enumValues.includes(value)) problems.push(`${place}: ${key} "${value}" is not known`);
    row[key] = value;
  }
  return row;
};

const add = (table: PgTable, rows: Row[]): void => {
  rowsByTable.set(getTableName(table), rows);
  idsByTable.set(getTableName(table), new Set(rows.map((row) => row._id)));
};

const findDuplicates = (rows: Row[], keyOf: (row: Row) => unknown, describe: (key: string) => string): void => {
  const seen = new Map<string, number>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === undefined || key === null) continue;
    const text = key instanceof Date ? key.toISOString().slice(0, 10) : String(key);
    seen.set(text, (seen.get(text) || 0) + 1);
  }
  for (const [key, times] of seen) if (times > 1) problems.push(`${describe(key)} (${times} records)`);
};

const rowsOf = (table: PgTable): Row[] => rowsByTable.get(getTableName(table)) || [];

/** Rules of the new tables that MongoDB did not enforce. */
const checkRules = (): void => {
  for (const { table } of STEPS) {
    const name = getTableName(table);
    for (const [key, column] of Object.entries(getTableColumns(table))) {
      if (column.isUnique) findDuplicates(rowsOf(table), (row) => row[key], (value) => `${name}: ${key} ${value} is used more than once`);
    }
  }
  const roomNumbers = new Map(rowsOf(t.rooms).map((room) => [room._id, room.roomNumber]));
  findDuplicates(
    rowsOf(t.stays).filter((stay) => stay.status === 'IN_HOUSE'),
    (stay) => stay.roomId,
    (roomId) => `stays: Room ${roomNumbers.get(roomId)} has more than one guest in house`
  );
  findDuplicates(
    rowsOf(t.cashierShifts).filter((shift) => shift.status === 'OPEN'),
    (shift) => shift.staffId,
    (staffId) => `cashier_shifts: staff member ${staffId} has more than one open shift`
  );
  for (const booking of rowsOf(t.reservations)) {
    if (booking.checkOutDate <= booking.checkInDate) problems.push(`reservations ${booking.bookingNumber}: leaves before or on the arrival day`);
  }
  for (const payment of rowsOf(t.payments)) {
    if (payment.refundAmount > payment.amount) problems.push(`payments ${payment.transactionId}: more was refunded than paid`);
  }
};

const print = (title: string, lines: string[]): void => {
  if (lines.length === 0) return;
  console.log(`\n${title} (${lines.length}):`);
  for (const line of lines.slice(0, 40)) console.log(`  - ${line}`);
  if (lines.length > 40) console.log(`  … and ${lines.length - 40} more`);
};

const read = async (): Promise<void> => {
  const client = new MongoClient(process.env.MONGODB_URI!, { serverSelectionTimeoutMS: 15_000 });
  try {
    const mongo = (await client.connect()).db();
    const names = (await mongo.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name);
    const unknown = names.filter((name) => !name.startsWith('system.') && !STEPS.some((step) => step.collection === name));
    print('Collections that the hotel system does not use, so they are not copied', unknown);

    for (const { collection, table, fill, list, later } of STEPS) {
      const docs: Document[] = await mongo.collection(collection).find().sort({ _id: 1 }).toArray();
      const name = getTableName(table);
      // The app only ever read the first settings document
      const used = collection === 'hotelsettings' ? docs.slice(0, 1) : docs;
      const rows: Row[] = [];
      const listRows: Row[] = [];
      for (const doc of used) {
        const place = `${name} ${labelOf(doc)}`;
        const row = toRow(fill ? fill(doc) : doc, table, place);
        if (!row) continue;
        rows.push(row);
        if (!list) continue;
        for (const [index, item] of ((doc[list.field] as Row[]) || []).entries()) {
          const _id = item._id ? String(item._id) : `${row._id}-${index + 1}`;
          const listRow = toRow(list.fill(item, row), list.table, `${place}, line ${index + 1}`, { _id, [list.parent]: row._id });
          if (listRow) listRows.push(listRow);
        }
      }
      add(table, rows);
      if (list) add(list.table, listRows);
      // The table that these point to is read later, so they are looked at again then
      for (const key of later || []) {
        if (!(key in getTableColumns(table))) throw new Error(`${name} has no column ${key}`);
      }
    }
  } finally {
    await client.close();
  }

  for (const { table, later } of STEPS) {
    const references = referencesOf(table);
    for (const key of later || []) {
      const known = idsByTable.get(references.get(key)!)!;
      for (const row of rowsOf(table)) {
        if (!row[key] || known.has(row[key])) continue;
        cleared.push(`${getTableName(table)} ${labelOf(row)}: ${key.replace(/Id$/, '')}`);
        row[key] = null;
      }
    }
  }
  checkRules();
};

const tablesInOrder = STEPS.flatMap(({ table, list }) => (list ? [table, list.table] : [table]));

const write = (): Promise<void> =>
  transaction(async () => {
    for (const { table, list, later = [] } of STEPS) {
      for (const target of list ? [table, list.table] : [table]) {
        const rows = rowsOf(target).map((row) => (target === table ? { ...row, ...Object.fromEntries(later.map((key) => [key, null])) } : row));
        for (let i = 0; i < rows.length; i += 200) await db().insert(target).values(rows.slice(i, i + 200));
      }
    }
    for (const { table, later } of STEPS) {
      const columns: Row = getTableColumns(table);
      for (const row of later ? rowsOf(table) : []) {
        const links = Object.fromEntries(later!.filter((key) => row[key]).map((key) => [key, row[key]]));
        if (Object.keys(links).length === 0) continue;
        await db().update(table).set({ ...links, updatedAt: row.updatedAt }).where(eq(columns._id, row._id));
      }
    }

    // Count again in PostgreSQL. A difference stops the copy, and nothing is kept
    const compare = (what: string, before: number, after: number): void => {
      if (Math.abs(before - after) > 0.005) throw new Error(`${what}: ${before} in MongoDB, but ${after} in PostgreSQL`);
    };
    for (const table of tablesInOrder) {
      const [{ rows }] = await db().select({ rows: count() }).from(table);
      compare(getTableName(table), rowsOf(table).length, rows);
    }
    const totalOf = (table: PgTable, key: string): number => round2(rowsOf(table).reduce((total, row) => total + (row[key] || 0), 0));
    for (const [table, key] of [
      [t.folios, 'grandTotal'],
      [t.folios, 'paidTotal'],
      [t.folios, 'balance'],
      [t.folioItems, 'total'],
      [t.payments, 'amount'],
      [t.payments, 'refundAmount'],
      [t.refunds, 'amount'],
      [t.restaurantOrders, 'total']
    ] as [PgTable, string][]) {
      const [{ total }] = await db()
        .select({ total: sum((getTableColumns(table) as Row)[key]) })
        .from(table);
      compare(`${getTableName(table)} ${key}`, totalOf(table, key), Number(total || 0));
      console.log(`  ${`${getTableName(table)} ${key}`.padEnd(28)} ETB ${totalOf(table, key).toLocaleString('en-US')}`);
    }
  });

const main = async (): Promise<number> => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set. Add the address of the old database to backend/.env.');
  const onlyCheck = process.argv.includes('--check');

  if (!onlyCheck) {
    for (const table of tablesInOrder) {
      const [{ found }] = await db().select({ found: sql<number>`count(*)::int` }).from(table);
      if (found > 0) {
        console.error(`Stopped: the PostgreSQL database already has data (${getTableName(table)}). Please use an empty one.`);
        return 1;
      }
    }
  }

  await read();
  console.log('\nFound in MongoDB:');
  for (const table of tablesInOrder) console.log(`  ${getTableName(table).padEnd(28)} ${rowsOf(table).length}`);
  print('Links to records that no longer exist, which are left empty', cleared);
  print('Records that point to something that no longer exists', broken);
  print('Problems to solve in MongoDB first', problems);

  if (problems.length > 0) {
    console.error('\nNothing was copied.');
    return 1;
  }
  if (broken.length > 0 && !process.argv.includes('--leave-out-broken')) {
    console.error('\nNothing was copied. To copy everything except the records listed above, add --leave-out-broken.');
    return 1;
  }
  if (onlyCheck) {
    console.log('\nNo problems found. Nothing was copied, because of --check.');
    return 0;
  }

  console.log('\nTotals, the same in both databases:');
  await write();
  console.log('\nDone. Everything was copied.');
  return 0;
};

main()
  .catch((error: any) => {
    const reason = error?.cause ?? error;
    console.error('\nNothing was copied.', reason?.detail || reason?.message || reason);
    if (reason?.code === '42P01') console.error('The tables are missing. Please run "npm run db:migrate" first.');
    return 1;
  })
  .then(async (code) => {
    await pool.end();
    process.exitCode = code;
  });
