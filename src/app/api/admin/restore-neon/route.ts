import { maintenanceResponse } from '../../../../lib/maintenance';
import { isPreviewEnvironment } from '../../../../lib/databasePolicy';
import { NextResponse } from 'next/server';
import { currentUserId } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { validBackupAdminKey } from '../../../../lib/backupExport';
import { decryptRestoreFile, migrationConnection } from '../../../../lib/backupRestore';
import { restoreToEmptyNeon } from '../../../../lib/neonRestore';
import { checkRateLimit, clientIp, registerFailure } from '../../../../lib/rateLimit';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'no-store, private', Pragma: 'no-cache', 'X-Content-Type-Options': 'nosniff' };
const fail = (message: string, status: number) => NextResponse.json({ message }, { status, headers });
export async function POST(request: Request) {
  const maintenance = maintenanceResponse();
  if (maintenance) return maintenance;
  if (isPreviewEnvironment()) return fail('أدوات التصدير والاستعادة الإدارية معطّلة في Preview.', 403);
  if (!process.env.GOLD_BACKUP_ADMIN_SECRET || process.env.GOLD_BACKUP_ADMIN_SECRET.length < 32) return fail('الأداة معطّلة؛ يلزم مفتاح التصدير الإداري.', 503);
  if (request.headers.get('origin') !== new URL(request.url).origin) return fail('طلب غير مسموح.', 403);
  const userId = await currentUserId();
  if (!userId) return fail('سجّل الدخول في التطبيق أولاً.', 401);
  const ip = clientIp(request), bucket = `neon-restore:${userId}`;
  if (!checkRateLimit(ip, bucket).allowed) return fail('محاولات كثيرة؛ انتظر 15 دقيقة.', 429);
  let body: any;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text) > 3300000) return fail('الملف أكبر من الحد المسموح.', 413);
    body = JSON.parse(text);
  } catch { return fail('طلب غير صالح.', 400); }
  if (!validBackupAdminKey(body.adminKey, process.env.GOLD_BACKUP_ADMIN_SECRET)) {
    registerFailure(ip, bucket); return fail('المفتاح الإداري غير صحيح.', 403);
  }
  registerFailure(ip, bucket);
  if (body.confirm !== 'RESTORE EMPTY GOLD NEON' || typeof body.backup !== 'string') return fail('يلزم تأكيد الاستعادة إلى قاعدة الاختبار الفارغة.', 400);
  try { migrationConnection(process.env.GOLD_MIGRATION_DATABASE_URL); }
  catch { return fail('رابط قاعدة الاختبار ناقص أو لا يطابق مضيف حاسبة الذهب المحدد. لم نتصل بأي قاعدة بديلة.', 503); }
  try {
    const result = await getDb().from('app_users').select('id').eq('id', userId).maybeSingle();
    if (result.error || !result.data) return fail('تعذر التحقق من الحساب الحالي في Supabase؛ لم تبدأ الاستعادة.', 401);
  } catch { return fail('تعذر التحقق من الحساب الحالي؛ لم تبدأ الاستعادة.', 503); }
  let snapshot: any;
  try { snapshot = await decryptRestoreFile(body.backup, body.password); }
  catch { return fail('فشل فحص النسخة: كلمة المرور أو المحتوى أو البنية غير صالحة. لم تبدأ الاستعادة.', 400); }
  try {
    const result = await restoreToEmptyNeon(snapshot);
    return NextResponse.json({ success: true, ...result }, { headers });
  } catch (error) {
    const code = (error as Error).message;
    if (code === 'TARGET_NOT_EMPTY') return fail('توقف آمن: قاعدة Neon ليست فارغة، وربما تمت استعادة سابقة. لا تحذف شيئاً ولا تكرر الاستعادة قبل المراجعة.', 409);
    // Never expose database errors, connection strings, account rows or password hashes.
    return fail('لم نستطع تأكيد نتيجة الاستعادة. لا تكررها ولا تمسح القاعدة؛ أرسل هذه الرسالة لنراجع حالة Neon أولاً. اتصال التطبيق لم يتغيّر.', 500);
  }
}
