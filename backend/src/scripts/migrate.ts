import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { pool } from '../db/index.js';

/** Bring the tables of the database in DATABASE_URL up to date. Running it again changes nothing. */
const main = async (): Promise<void> => {
  try {
    await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
    console.log(`[Database] The tables on ${new URL(process.env.DATABASE_URL!).hostname} are up to date.`);
  } catch (error: any) {
    console.error('[Database] The update failed, nothing was changed:', error?.cause ?? error);
    process.exitCode = 1;
  }
  await pool.end();
};

main();
