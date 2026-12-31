import { isPreviewEnvironment } from '../../../../lib/databasePolicy';
import { NextResponse } from 'next/server';
import { currentUserId } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { clientIp, checkRateLimit, registerFailure } from '../../../../lib/rateLimit';
import { encryptBackup, logicalDigest, MAX_BACKUP_BYTES, validBackupAdminKey } from '../../../../lib/backupExport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'no-store, private', 'Pragma': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
const fail = (message: string, status: number) => NextResponse.json({ message }, { status, headers });

export async function POST(request: Request) {
  if (isPreviewEnvironment()) return fail('أدوات التصدير والاستعادة الإدارية معطّلة في Preview.', 403);
  // Disabled unless the owner explicitly configures this temporary export.
  if (!process.env.GOLD_BACKUP_ADMIN_SECRET || process.env.GOLD_BACKUP_ADMIN_SECRET.length < 32) {
    return fail('أداة التصدير معطلة: اضبط GOLD_BACKUP_ADMIN_SECRET بمفتاح عشوائي لا يقل عن 32 حرفاً.', 503);
  }
  if (request.headers.get('origin') !== new URL(request.url).origin) return fail('طلب غير مسموح.', 403);
  const userId = await currentUserId();
  if (!userId) return fail('سجّل الدخول من الصفحة الرئيسية ثم عُد إلى هذه الصفحة.', 401);
  const bucket = `admin-backup:${userId}`;
  const ip = clientIp(request);
  if (!checkRateLimit(ip, bucket).allowed) return fail('محاولات كثيرة؛ انتظر 15 دقيقة.', 429);
  let body: any;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return fail('الطلب أكبر من المسموح.', 413);
    body = JSON.parse(raw);
  } catch { return fail('طلب غير صالح.', 400); }
  if (!validBackupAdminKey(body.adminKey, process.env.GOLD_BACKUP_ADMIN_SECRET)) {
    registerFailure(ip, bucket);
    return fail('مفتاح التصدير الإداري غير صحيح.', 403);
  }
  if (typeof body.password !== 'string' || body.password.length < 16 || body.password.length > 1024) {
    return fail('استخدم كلمة مرور للنسخة بين 16 و1024 حرفاً.', 400);
  }
  // Rate-limit authorized expensive exports too (per warm instance, not a distributed limiter).
  registerFailure(ip, bucket);
  try {
    const db = getDb();
    const user = await db.from('app_users').select('id').eq('id', userId).maybeSingle();
    if (user.error || !user.data) return fail('الحساب غير متاح؛ أعد تسجيل الدخول.', 401);
    const tables = [
      ['app_users', 'id'], ['app_user_data', 'user_id'],
      ['push_subscriptions', 'endpoint'], ['branches', 'id'],
    ] as const;
    async function readAll() {
      const rows: Record<string, any[]> = {};
      const absent: string[] = [];
      let bytes = 0;
      for (const [table, key] of tables) {
        const collected: any[] = [];
        for (let offset = 0; ; offset += 100) {
          if (offset >= 10000) throw new Error('LIMIT');
          const result = await db.from(table).select('*').order(key).range(offset, offset + 99);
          if (result.error) {
            if (table === 'branches' && offset === 0 && ['PGRST205', '42P01'].includes(result.error.code)) {
              absent.push(table); break;
            }
            throw new Error('READ_FAILED');
          }
          const page = result.data || [];
          bytes += Buffer.byteLength(JSON.stringify(page));
          if (bytes > MAX_BACKUP_BYTES - 16384) throw new Error('LIMIT');
          collected.push(...page);
          if (page.length < 100) { rows[table] = collected; break; }
        }
      }
      return { rows, absent };
    }
    // No RPC/schema writes. Two identical reads detect changes but ARE NOT an atomic DB snapshot.
    const first = await readAll();
    const second = await readAll();
    if (logicalDigest(first) !== logicalDigest(second)) {
      return fail('البيانات تغيّرت أثناء القراءة. أوقف التعديلات والمزامنة من الأجهزة الأخرى مؤقتاً ثم أعد المحاولة.', 409);
    }
    const ids = new Set(second.rows.app_users.map(r => r.id));
    if (second.rows.app_user_data.some(r => !ids.has(r.user_id))) throw new Error('ORPHAN');
    const snapshot = {
      format: 'gold-logical-rows', version: 1, createdAt: new Date().toISOString(),
      scope: 'all-application-accounts',
      consistency: 'two-matching-reads-not-transactional',
      restoreStatus: 'not-restore-tested',
      includes: 'application rows only; not a full PostgreSQL schema/platform backup',
      counts: Object.fromEntries(Object.entries(second.rows).map(([name, rows]) => [name, rows.length])),
      absentTables: second.absent, contentSha256: logicalDigest(second.rows), tables: second.rows,
    };
    const encrypted = await encryptBackup(snapshot, body.password);
    return new NextResponse(JSON.stringify(encrypted), {
      headers: { ...headers, 'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="gold-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.goldbackup"` },
    });
  } catch {
    // Never log payloads, credentials, password hashes or push subscription secrets.
    return fail('تعذّر تصدير نسخة كاملة ضمن الحدود الآمنة. لم يتم تغيير أي بيانات. لا تعتمد على ملف جزئي.', 500);
  }
}
