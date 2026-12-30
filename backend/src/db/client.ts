import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as relations from './relations.js';
import * as tables from './schema.js';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Add the address of your PostgreSQL database to backend/.env (see .env.example).');
}

// Small on purpose: on Vercel every running copy of the server opens its own connections
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DATABASE_POOL_SIZE) || 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000
});
// The host may close a connection that is not in use; the pool then opens a new one
pool.on('error', (error) => console.error('[Database] A connection was lost:', error.message));

const main = drizzle(pool, { schema: { ...tables, ...relations }, casing: 'snake_case' });
type Transaction = Parameters<Parameters<typeof main.transaction>[0]>[0];
const running = new AsyncLocalStorage<Transaction>();

/** The database, or the transaction that the calling code runs in. */
export const db = () => running.getStore() ?? main;

/**
 * Run work so that all of it is saved, or nothing when it fails. Every db() inside uses the same
 * transaction, also in the services it calls. Work inside must wait for one query before the next,
 * and must not send emails or call other servers.
 */
export const transaction = <T>(work: () => Promise<T>): Promise<T> =>
  running.getStore() ? work() : main.transaction((tx) => running.run(tx, work));

const ROOM_PLAN_LOCK = 7_301;

/**
 * A transaction that gives out or moves rooms. Only one runs at a time, so two people can never be
 * given the same room for the same nights: the second sees what the first saved.
 */
export const changeRoomPlan = <T>(work: () => Promise<T>): Promise<T> =>
  transaction(async () => {
    await db().execute(sql`select pg_advisory_xact_lock(${ROOM_PLAN_LOCK})`);
    return work();
  });
