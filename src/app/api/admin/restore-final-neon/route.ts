import { verifyFinalSourceSnapshot } from '../../../../lib/finalSourceCheck';
import { writesPaused } from '../../../../lib/maintenance';
import { databaseProvider } from '../../../../lib/databasePolicy';
import { productionTargetConnection } from '../../../../lib/productionTarget';
import { isPreviewEnvironment } from '../../../../lib/databasePolicy';
import { NextResponse } from 'next/server';
import { currentUserId } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { validBackupAdminKey } from '../../../../lib/backupExport';
import { decryptRestoreFile } from '../../../../lib/backupRestore';
import { restoreToEmptyProductionNeon } from '../../../../lib/neonRestore';
import { checkRateLimit, clientIp, registerFailure } from '../../../../lib/rateLimit';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'no-store, private', Pragma: 'no-cache', 'X-Content-Type-Options': 'nosniff' };
const fail = (message: string, status: number) => NextResponse.json({ message }, { status, headers });
export async function POST(request: Request) {
  // Intentional administrative import while normal application writes are paused.
  if (process.env.VERCEL_ENV !== 'production' || process.env.GOLD_FINAL_RESTORE_ENABLED !== '1' || !writesPaused()) {
    return fail('الاستعادة النهائية معطلة؛ يلزم وضع صيانة وإعداد إداري مستقل.', 403);
  }
  try { if (databaseProvider() !== 'supabase') return fail('يجب أن يبقى المصدر Supabase حتى اكتمال الاستعادة.', 403); }
  catch { return fail('إعداد المصدر غير صالح.', 503); }
  if (isPreviewEnvironment()) return fail('أدوات التصدير والاستعادة الإدارية معطّلة في Preview.', 403);
  if (!process.env.GOLD_BACKUP_ADMIN_SECRET || process.env.GOLD_BACKUP_ADMIN_SECRET.length < 32) return fail('الأداة معطّلة؛ يلزم مفتاح التصدير الإداري.', 503);
  if (request.headers.get('origin') !== new URL(request.url).origin) return fail('طلب غير مسموح.', 403);
  const userId = await currentUserId();
  if (!userId) return fail('سجّل الدخول في التطبيق أولاً.', 401);
  const ip = clientIp(request), bucket = `final-neon-restore:${userId}`;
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
  if (body.confirm !== 'RESTORE FINAL EMPTY GOLD NEON' || typeof body.backup !== 'string') return fail('يلزم تأكيد الاستعادة إلى القاعدة النهائية الفارغة.', 400);
  try { productionTargetConnection(process.env.GOLD_FINAL_RESTORE_DATABASE_URL); }
  catch { return fail('رابط القاعدة النهائية ناقص أو لا يطابق الهدف المعتمد. لم نتصل بأي قاعدة بديلة.', 503); }
  try {
    const result = await getDb().from('app_users').select('id').eq('id', userId).maybeSingle();
    if (result.error || !result.data) return fail('تعذر التحقق من الحساب الحالي في Supabase؛ لم تبدأ الاستعادة.', 401);
  } catch { return fail('تعذر التحقق من الحساب الحالي؛ لم تبدأ الاستعادة.', 503); }
  // DB-level freeze proof covers old deployments too. Missing RPC fails closed.
  try {
    const { data: frozen, error } = await getDb().rpc('gold_migration_freeze_status');
    if (error || frozen !== true) return fail('لم يثبت تجميد قاعدة المصدر؛ لم تبدأ الاستعادة.', 409);
  } catch { return fail('تعذر تأكيد تجميد المصدر؛ لم تبدأ الاستعادة.', 503); }
  let snapshot: any;
  try { snapshot = await decryptRestoreFile(body.backup, body.password); }
  catch { return fail('فشل فحص النسخة: كلمة المرور أو المحتوى أو البنية غير صالحة. لم تبدأ الاستعادة.', 400); }
  try { await verifyFinalSourceSnapshot(snapshot, getDb()); }
  catch { return fail('النسخة لا تطابق المصدر المجمّد أو تعذر التحقق منه؛ لم تبدأ الاستعادة. لا تعتمد نسخة قديمة.', 409); }
  try {
    const result = await restoreToEmptyProductionNeon(snapshot);
    return NextResponse.json({ success: true, ...result }, { headers });
  } catch (error) {
    const code = (error as Error).message;
    if (code === 'TARGET_NOT_EMPTY') return fail('توقف آمن: قاعدة Neon ليست فارغة، وربما تمت استعادة سابقة. لا تحذف شيئاً ولا تكرر الاستعادة قبل المراجعة.', 409);
    // Never expose database errors, connection strings, account rows or password hashes.
    return fail('لم نستطع تأكيد نتيجة الاستعادة. لا تكررها ولا تمسح القاعدة؛ أرسل هذه الرسالة لنراجع حالة Neon أولاً. اتصال التطبيق لم يتغيّر.', 500);
  }
}
