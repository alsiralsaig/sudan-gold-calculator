import { logicalDigest, MAX_BACKUP_BYTES } from './backupExport';
import { normalizedRows, RESTORE_TABLES } from './backupRestore';

/** Re-read the frozen authoritative source, so an older backup cannot silently replace newer data. */
export async function verifyFinalSourceSnapshot(snapshot: any, db: any): Promise<void> {
  async function frozen() {
    const result = await db.rpc('gold_migration_freeze_status');
    if (result.error || result.data !== true) throw new Error('SOURCE_NOT_FROZEN');
  }
  await frozen();
  let bytes = 0;
  for (const table of RESTORE_TABLES) {
    const key = table === 'app_users' || table === 'branches' ? 'id' : table === 'app_user_data' ? 'user_id' : 'endpoint';
    const rows: any[] = [];
    for (let offset = 0; ; offset += 100) {
      if (offset >= 10000) throw new Error('SOURCE_LIMIT');
      const result = await db.from(table).select('*').order(key).range(offset, offset + 99);
      if (result.error) {
        if (table === 'branches' && offset === 0 && ['PGRST205', '42P01'].includes(result.error.code)) break;
        throw new Error('SOURCE_READ_FAILED');
      }
      const page = result.data || [];
      bytes += Buffer.byteLength(JSON.stringify(page));
      if (bytes > MAX_BACKUP_BYTES) throw new Error('SOURCE_LIMIT');
      rows.push(...page);
      if (page.length < 100) break;
    }
    if (logicalDigest(normalizedRows(table, rows)) !== logicalDigest(normalizedRows(table, snapshot.tables[table] || []))) {
      throw new Error('FINAL_SOURCE_MISMATCH');
    }
  }
  await frozen();
}
