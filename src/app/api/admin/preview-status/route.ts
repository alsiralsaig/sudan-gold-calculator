import { NextResponse } from 'next/server';
import { currentUserId } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { databaseProvider, isPreviewEnvironment } from '../../../../lib/databasePolicy';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store, private' };
export async function GET() {
  if (!isPreviewEnvironment()) return NextResponse.json({ message: 'Not found' }, { status: 404, headers });
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ message: 'سجل الدخول إلى نسخة Preview أولاً.' }, { status: 401, headers });
  try {
    const provider = databaseProvider();
    const { data, error } = await getDb().from('app_users').select('id').eq('id', userId).maybeSingle();
    if (error || !data) throw new Error('CHECK_FAILED');
    return NextResponse.json({ ready: true, provider, environment: 'preview', pushSendingEnabled: false, productionSwitched: false }, { headers });
  } catch {
    return NextResponse.json({ ready: false, message: 'تعذر تأكيد اتصال Neon المعزول؛ لا تتابع اختبار الكتابة.' }, { status: 503, headers });
  }
}
