import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema.js';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn('[BizFlow] DATABASE_URL is not set. Database queries will fail until .env is configured.');
}

const isLocalDb =
  connectionString &&
  (connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('sslmode=disable'));

// prepare: false is required when connecting through Supabase PgBouncer Transaction Pooler (port 6543)
const client = connectionString
  ? postgres(connectionString, {
      prepare: false,
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      ...(isLocalDb ? {} : { ssl: 'require' }),
    })
  : null;

export const db = client ? drizzle(client, { schema }) : null;
export { schema };
