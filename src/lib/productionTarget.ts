import { MIGRATION_HOST } from './backupRestore';

/** Explicitly pinned FINAL target, never the previously restored Preview target. */
export function productionTargetConnection(
  value: string | undefined,
  env: Record<string, string | undefined> = process.env,
) {
  const host = env.GOLD_PRODUCTION_DATABASE_HOST || '';
  const database = env.GOLD_PRODUCTION_DATABASE_NAME || '';
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(database)) throw new Error('FINAL_TARGET_CONFIG');
  if (env.VERCEL_ENV !== 'production' || !/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(host) || host === MIGRATION_HOST) {
    throw new Error('FINAL_TARGET_CONFIG');
  }
  let url: URL;
  try { url = new URL(value || ''); } catch { throw new Error('FINAL_TARGET_CONFIG'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== host ||
      url.pathname !== '/' + database || decodeURIComponent(url.username) !== 'neondb_owner' ||
      !url.password || (url.port && url.port !== '5432') || url.hash) throw new Error('FINAL_TARGET_CONFIG');
  url.search = '';
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: true },
    enableChannelBinding: true, connectionTimeoutMillis: 10000, query_timeout: 20000 };
}
