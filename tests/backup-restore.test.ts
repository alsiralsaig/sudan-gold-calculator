import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encryptBackup, logicalDigest } from '../src/lib/backupExport';
import { decryptRestoreFile, MIGRATION_HOST, migrationConnection, normalizedRows, validateSnapshot } from '../src/lib/backupRestore';
import { restoreToEmptyNeon } from '../src/lib/neonRestore';
const password = 'synthetic-restore-password-123';
function snapshot() {
  const tables = {
    app_users: [{id:'u',email:'example@example.invalid',password_hash:'a'.repeat(32)+':'+ 'b'.repeat(128),created_at:'2026-01-01T00:00:00+00:00'}],
    app_user_data: [{user_id:'u',payload:{partners:[{id:'p1',name:'السر الصائغ'}]},updated_at:'2026-01-01T00:00:00+00:00'}],
    push_subscriptions: [],
  };
  return {format:'gold-logical-rows', version:1, scope:'all-application-accounts', tables, counts:{app_users:1,app_user_data:1,push_subscriptions:0}, absentTables:['branches'],contentSha256:logicalDigest(tables)};
}
test('migration is pinned to new gold host, correct db and verified TLS', () => {
 const url=`postgresql://neondb_owner:synthetic@${MIGRATION_HOST}/neondb?sslmode=require&options=unsafe`;
 const config=migrationConnection(url);
 assert.equal(config.ssl.rejectUnauthorized,true);
 assert.equal(new URL(config.connectionString).search,'');
 for (const bad of [undefined,'postgres://x:y@localhost/neondb',url.replace(MIGRATION_HOST,'ep-divine-breeze-b9rvj0p4-pooler.c-7.eu-central-1.aws.neon.tech'),url.replace('/neondb?','/other?')]) {
  assert.throws(()=>migrationConnection(bad));
 }
});
test('decrypt export and validate rows without changing nested payload or account hashes', async () => {
 const original=snapshot();
 const encrypted=await encryptBackup(original,password);
 assert.deepEqual(await decryptRestoreFile(JSON.stringify(encrypted),password),original);
 await assert.rejects(()=>decryptRestoreFile(JSON.stringify(encrypted),'wrong-password-long-enough'));
});
test('rejects counts, unknown columns, orphaned users and digest mismatch before SQL', () => {
 const a=snapshot(); a.counts.app_users=2; assert.throws(()=>validateSnapshot(a));
 const b=snapshot(); (b.tables.app_users[0] as any).extra='x'; assert.throws(()=>validateSnapshot(b));
 const c=snapshot(); c.tables.app_user_data[0].user_id='missing';c.contentSha256=logicalDigest(c.tables);assert.throws(()=>validateSnapshot(c));
 const d=snapshot();d.contentSha256='wrong';assert.throws(()=>validateSnapshot(d));
});
test('timestamp normalization and row order tolerate PostgreSQL JSON formatting only', () => {
 assert.equal(logicalDigest(normalizedRows('app_users',[{id:'b',created_at:'2026-01-01T00:00:00+00:00'},{id:'a',created_at:null}])),logicalDigest(normalizedRows('app_users',[{id:'a',created_at:null},{id:'b',created_at:'2026-01-01T00:00:00.000Z'}])));
});
test('non-empty target aborts and rolls back without issuing schema or data writes', async () => {
 const previous=process.env.GOLD_MIGRATION_DATABASE_URL;
 process.env.GOLD_MIGRATION_DATABASE_URL=`postgres://neondb_owner:synthetic@${MIGRATION_HOST}/neondb`;
 const calls:string[]=[];
 const fake={connect:async()=>{},end:async()=>{},query:async(sql:string)=>{calls.push(sql);return {rows:sql.startsWith('SELECT c.relname')?[{relname:'existing'}]:[]};}};
 try {
  await assert.rejects(()=>restoreToEmptyNeon(snapshot(),()=>fake as any),/TARGET_NOT_EMPTY/);
  assert.ok(calls.includes('ROLLBACK'));
  assert.ok(!calls.some(s=>s.includes('CREATE TABLE')||s.startsWith('INSERT')));
 } finally {if(previous===undefined) delete process.env.GOLD_MIGRATION_DATABASE_URL;else process.env.GOLD_MIGRATION_DATABASE_URL=previous;}
});
test('restore route requires same-origin session, separate key, explicit confirmation and never switches app DB', () => {
 const code=readFileSync(new URL('../src/app/api/admin/restore-neon/route.ts',import.meta.url),'utf8');
 assert.ok(code.includes('await currentUserId()'));
 assert.ok(code.includes('validBackupAdminKey(body.adminKey'));
 assert.ok(code.includes("request.headers.get('origin')"));
 assert.ok(code.includes('RESTORE EMPTY GOLD NEON'));
 assert.ok(!/export async function (GET|DELETE|PUT)/.test(code));
 assert.ok(!code.includes('console.log'));
 const db=readFileSync(new URL('../src/lib/db.ts',import.meta.url),'utf8');
 assert.ok(!db.includes('GOLD_MIGRATION_DATABASE_URL'));
});
