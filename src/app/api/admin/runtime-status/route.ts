import { NextResponse } from 'next/server';
import { currentUserId, isAuthConfigured } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { databaseProvider } from '../../../../lib/databasePolicy';
import { writesPaused } from '../../../../lib/maintenance';
import { isPushConfigured } from '../../../../lib/push';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store, private' };
export async function GET() {
  if (process.env.VERCEL_ENV !== 'production') return NextResponse.json({message:'Not found'},{status:404,headers});
  if (!isAuthConfigured()) return NextResponse.json({ready:false},{status:503,headers});
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({message:'سجل الدخول أولاً.'},{status:401,headers});
  try {
    const provider = databaseProvider();
    const {data,error} = await getDb().from('app_users').select('id').eq('id',userId).maybeSingle();
    if (error || !data) throw new Error('CHECK_FAILED');
    return NextResponse.json({ready:true,provider,environment:'production',writesPaused:writesPaused(),pushSendingEnabled:isPushConfigured()},{headers});
  } catch {return NextResponse.json({ready:false,message:'تعذر تأكيد اتصال قاعدة البيانات؛ لا تفتح الكتابة.'},{status:503,headers});}
}
