import { createDecipheriv, pbkdf2 } from 'node:crypto';
import { promisify } from 'node:util';
import { BACKUP_ITERATIONS, logicalDigest, MAX_BACKUP_BYTES } from './backupExport';
const derive = promisify(pbkdf2);
export const MIGRATION_HOST = 'ep-lucky-union-bgz7u1wj-pooler.c-9.eu-central-1.aws.neon.tech';
export const RESTORE_TABLES = ['app_users', 'app_user_data', 'push_subscriptions', 'branches'] as const;
const columns: Record<string, string[]> = {
  app_users: ['id', 'email', 'password_hash', 'created_at'],
  app_user_data: ['user_id', 'payload', 'updated_at'],
  push_subscriptions: ['endpoint', 'user_id', 'p256dh', 'auth', 'device', 'user_agent', 'created_at', 'updated_at'],
  branches: ['id', 'user_id', 'name', 'code', 'phone', 'address', 'receipt_name', 'notes', 'archived', 'created_at', 'updated_at'],
};
export const RESTORE_COLUMNS = columns;
export function migrationConnection(value: string | undefined) {
  if (!value) throw new Error('TARGET_CONFIG');
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== MIGRATION_HOST ||
      url.pathname !== '/neondb' || decodeURIComponent(url.username) !== 'neondb_owner' ||
      !url.password || (url.port && url.port !== '5432') || url.hash) throw new Error('TARGET_CONFIG');
  // Only keep a connection timeout-independent application name. No URL options may override TLS/host.
  url.search = '';
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: true },
    enableChannelBinding: true, connectionTimeoutMillis: 10000, query_timeout: 20000 };
}
function decode(value: any, size?: number): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('INVALID_BACKUP');
  const data = Buffer.from(value, 'base64');
  if (data.toString('base64') !== value || (size !== undefined && data.length !== size)) throw new Error('INVALID_BACKUP');
  return data;
}
export async function decryptRestoreFile(text: string, password: string) {
  if (typeof password !== 'string' || password.length < 16 || password.length > 1024 ||
      Buffer.byteLength(text) > 3 * 1024 * 1024) throw new Error('INVALID_BACKUP');
  const e = JSON.parse(text);
  if (e.format !== 'gold-encrypted-backup' || e.version !== 1 || e.kdf !== 'PBKDF2-SHA256' ||
      e.iterations !== BACKUP_ITERATIONS || e.cipher !== 'AES-256-GCM') throw new Error('INVALID_BACKUP');
  const salt = decode(e.salt, 16), iv = decode(e.iv, 12), ciphertext = decode(e.ciphertext);
  if (ciphertext.length < 17 || ciphertext.length > MAX_BACKUP_BYTES + 16) throw new Error('INVALID_BACKUP');
  const key = await derive(password, salt, BACKUP_ITERATIONS, 32, 'sha256');
  let plain: Buffer | undefined;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(ciphertext.subarray(-16));
    plain = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
    const snapshot = JSON.parse(plain.toString('utf8'));
    validateSnapshot(snapshot);
    return snapshot;
  } finally { key.fill(0); plain?.fill(0); }
}
export function validateSnapshot(s: any) {
  if (!s || s.format !== 'gold-logical-rows' || s.version !== 1 || s.scope !== 'all-application-accounts' ||
      !s.tables || !s.counts || !s.contentSha256) throw new Error('INVALID_BACKUP');
  for (const t of Object.keys(s.tables)) if (!RESTORE_TABLES.includes(t as any)) throw new Error('UNKNOWN_TABLE');
  for (const t of RESTORE_TABLES) {
    const rows = s.tables[t];
    if (t === 'branches' && rows === undefined && s.absentTables?.includes('branches')) continue;
    if (!Array.isArray(rows) || rows.length > 10000 || rows.length !== s.counts[t]) throw new Error('INVALID_COUNTS');
    const primary = t === 'app_users' || t === 'branches' ? 'id' : t === 'app_user_data' ? 'user_id' : 'endpoint';
    const ids = new Set<string>();
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row) ||
          Object.keys(row).some(c => !columns[t].includes(c)) ||
          columns[t].some(c => !Object.prototype.hasOwnProperty.call(row, c))) throw new Error('INVALID_COLUMNS');
      if (typeof row[primary] !== 'string' || !row[primary] || ids.has(row[primary])) throw new Error('INVALID_ID');
      ids.add(row[primary]);
      for (const field of ['created_at', 'updated_at']) {
        if (field in row && row[field] !== null &&
            (typeof row[field] !== 'string' || !Number.isFinite(Date.parse(row[field])))) throw new Error('INVALID_DATE');
      }
    }
  }
  if (!s.tables.app_users.length) throw new Error('NO_USERS');
  if (logicalDigest(s.tables) !== s.contentSha256) throw new Error('CONTENT_MISMATCH');
  const users = new Set(s.tables.app_users.map((r: any) => r.id));
  const emails = new Set<string>();
  for (const r of s.tables.app_users) {
    if (typeof r.email !== 'string' || !r.email || emails.has(r.email) ||
        typeof r.password_hash !== 'string' || !/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(r.password_hash)) throw new Error('INVALID_ACCOUNT');
    emails.add(r.email);
  }
  for (const t of ['app_user_data', 'branches']) for (const r of s.tables[t] || []) {
    if (!users.has(r.user_id)) throw new Error('ORPHAN');
  }
}
export function normalizedRows(table: string, rows: any[]) {
  const primary = table === 'app_users' || table === 'branches' ? 'id' : table === 'app_user_data' ? 'user_id' : 'endpoint';
  return rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) =>
    [key, ['created_at', 'updated_at'].includes(key) && value !== null ? new Date(value as any).toISOString() : value]
  ))).sort((a, b) => String(a[primary]) < String(b[primary]) ? -1 : String(a[primary]) > String(b[primary]) ? 1 : 0);
}
