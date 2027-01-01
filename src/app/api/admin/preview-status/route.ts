import { NextResponse } from 'next/server';
import { currentUserId, isAuthConfigured } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { databaseProvider, isPreviewEnvironment } from '../../../../lib/databasePolicy';
import { migrationConnection } from '../../../../lib/backupRestore';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store, private' };
export async function GET() {
  if (!isPreviewEnvironment()) return NextResponse.json({ message: 'Not found' }, { status: 404, headers });
  // Public configuration diagnostics contain booleans only: no keys, URLs, user IDs or rows.
  let providerConfigured = false;
  let databaseTargetMatches = false;
  try { providerConfigured = databaseProvider() === 'neon-preview'; } catch {}
  try { migrationConnection(process.env.GOLD_PREVIEW_DATABASE_URL); databaseTargetMatches = true; } catch {}
  const checks = {
    providerConfigured,
    databaseUrlConfigured: Boolean(process.env.GOLD_PREVIEW_DATABASE_URL),
    databaseTargetMatches,
    sessionConfigured: isAuthConfigured(),
  };
  if (!Object.values(checks).every(Boolean)) {
    return NextResponse.json({ ready: false, checks, message: 'إعداد Preview غير مكتمل أو لا يطابق القاعدة المحددة؛ أرسل نتيجة checks فقط بدون أسرار.' }, { status: 503, headers });
  }
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ checks, message: 'إعدادات الاتصال الأساسية سليمة؛ سجل الدخول إلى نسخة Preview أولاً.' }, { status: 401, headers });
  try {
    const { data, error } = await getDb().from('app_users').select('id').eq('id', userId).maybeSingle();
    if (error || !data) throw new Error('CHECK_FAILED');
    return NextResponse.json({ ready: true, checks, provider: 'neon-preview', environment: 'preview', pushSendingEnabled: false, productionSwitched: false }, { headers });
  } catch {
    return NextResponse.json({ ready: false, checks, message: 'تعذر تأكيد اتصال Neon المعزول؛ لا تتابع اختبار الكتابة.' }, { status: 503, headers });
  }
}
