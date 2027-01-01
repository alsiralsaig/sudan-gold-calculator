import { productionTargetConnection } from './productionTarget';
import { databaseProvider } from './databasePolicy';
import { Client } from 'pg';
import { logicalDigest } from './backupExport';
import { migrationConnection, MIGRATION_HOST, normalizedRows, RESTORE_COLUMNS, RESTORE_TABLES, validateSnapshot } from './backupRestore';

const schema = `
CREATE TABLE public.app_users (id text PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text NOT NULL, created_at timestamptz DEFAULT now());
CREATE TABLE public.app_user_data (user_id text PRIMARY KEY REFERENCES public.app_users(id) ON DELETE CASCADE, payload jsonb, updated_at timestamptz DEFAULT now());
CREATE TABLE public.push_subscriptions (endpoint text PRIMARY KEY, user_id uuid NOT NULL, p256dh text, auth text, device text DEFAULT 'other', user_agent text DEFAULT '', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE INDEX push_subscriptions_user_idx ON public.push_subscriptions(user_id);
CREATE TABLE public.branches (id text PRIMARY KEY, user_id text NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE, name text NOT NULL, code text, phone text, address text, receipt_name text, notes text, archived boolean NOT NULL DEFAULT false, created_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX branches_user_id_idx ON public.branches(user_id);
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_user_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.gold_migration_receipt (id integer PRIMARY KEY CHECK (id = 1), restored_at timestamptz NOT NULL DEFAULT now(), source_created_at text, source_sha256 text NOT NULL, counts jsonb NOT NULL);
ALTER TABLE public.gold_migration_receipt ENABLE ROW LEVEL SECURITY;
`;

/** Application-specific restore test. Never alters Supabase or the runtime DB configuration. */
export async function restoreToEmptyNeon(
  snapshot: any,
  makeClient = (config: ReturnType<typeof migrationConnection>) => new Client(config),
) {
  return restoreSnapshotToEmptyTarget(snapshot, migrationConnection(process.env.GOLD_MIGRATION_DATABASE_URL), MIGRATION_HOST, makeClient);
}

/** Final import is a separate, explicit admin-only operation, never a runtime fallback. */
export async function restoreToEmptyProductionNeon(
  snapshot: any,
  makeClient = (config: ReturnType<typeof productionTargetConnection>) => new Client(config),
) {
  if (process.env.GOLD_FINAL_RESTORE_ENABLED !== '1' || databaseProvider() !== 'supabase') {
    throw new Error('FINAL_RESTORE_DISABLED');
  }
  const config = productionTargetConnection(process.env.GOLD_FINAL_RESTORE_DATABASE_URL);
  return restoreSnapshotToEmptyTarget(snapshot, config, process.env.GOLD_PRODUCTION_DATABASE_HOST!, makeClient);
}

async function restoreSnapshotToEmptyTarget(
  snapshot: any,
  config: ReturnType<typeof migrationConnection>,
  targetHost: string,
  makeClient: (config: ReturnType<typeof migrationConnection>) => Client,
) {
  validateSnapshot(snapshot);
  const client = makeClient(config);
  let committed = false;
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '20s'");
    await client.query("SELECT pg_advisory_xact_lock(719312, 1)");
    const existing = await client.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')`);
    if (existing.rows.length) throw new Error('TARGET_NOT_EMPTY');
    await client.query(schema);
    for (const table of RESTORE_TABLES) {
      const rows = snapshot.tables[table] || [];
      const cols = RESTORE_COLUMNS[table];
      // SQL identifiers are from the fixed allowlist; all values use query parameters.
      for (let offset = 0; offset < rows.length; offset += 50) {
        const batch = rows.slice(offset, offset + 50);
        const values: any[] = [];
        const tuples = batch.map((row: any) => '(' + cols.map(col => {
          values.push(col === 'payload' && row[col] !== null ? JSON.stringify(row[col]) : row[col]);
          return '$' + values.length;
        }).join(',') + ')');
        await client.query(`INSERT INTO public.${table} (${cols.join(',')}) VALUES ${tuples.join(',')}`, values);
      }
      const readback = await client.query(`SELECT row_to_json(t) AS row FROM public.${table} t`);
      if (logicalDigest(normalizedRows(table, readback.rows.map(r => r.row))) !== logicalDigest(normalizedRows(table, rows))) {
        throw new Error('READBACK_MISMATCH');
      }
    }
    const counts = Object.fromEntries(RESTORE_TABLES.map(t => [t, (snapshot.tables[t] || []).length]));
    await client.query('INSERT INTO public.gold_migration_receipt(id,source_created_at,source_sha256,counts) VALUES (1,$1,$2,$3)',
      [snapshot.createdAt || null, snapshot.contentSha256, JSON.stringify(counts)]);
    await client.query('COMMIT'); committed = true;
    // A new read after COMMIT confirms visibility; connection errors mean outcome must be checked, not blindly retried.
    const receipt = await client.query('SELECT counts FROM public.gold_migration_receipt WHERE id=1');
    if (!receipt.rows.length) throw new Error('RECEIPT_MISSING');
    return { host: targetHost, counts: receipt.rows[0].counts, verified: 'transactional-insert-and-full-row-readback', applicationSwitched: false };
  } catch (error) {
    if (!committed) { try { await client.query('ROLLBACK'); } catch {} }
    if ((error as Error).message === 'TARGET_NOT_EMPTY') throw error;
    throw new Error(committed ? 'COMMITTED_CHECK_REQUIRED' : 'RESTORE_CHECK_REQUIRED');
  } finally { await client.end().catch(() => {}); }
}
