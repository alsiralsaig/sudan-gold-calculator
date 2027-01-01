import { maintenanceResponse } from '../../../../lib/maintenance';
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { ensureSchema, getDb } from '../../../../lib/db';
import { AuthConfigError, hashPassword, isAuthConfigured, setSession } from '../../../../lib/auth';

export async function POST(request: Request) {
  const maintenance = maintenanceResponse();
  if (maintenance) return maintenance;
  try {
    const { email, password } = await request.json();
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized || String(password || '').length < 6) return NextResponse.json({ success: false, message: 'البريد وكلمة المرور غير صحيحة' }, { status: 400 });
    await ensureSchema();
    const db = getDb();
    const id = randomUUID();
    const { error } = await db.from('app_users').insert({ id, email: normalized, password_hash: hashPassword(password) });
    if (error) throw error;
    await setSession(id);
    return NextResponse.json({ success: true, email: normalized });
  } catch (e: any) {
    console.error('Supabase signup error:', e);
    if (e instanceof AuthConfigError || !isAuthConfigured()) {
      return NextResponse.json(
        {
          success: false,
          code: 'server-not-configured',
          message: 'الخادم غير مهيّأ للمزامنة: مفتاح AUTH_SECRET ناقص في إعدادات Vercel',
        },
        { status: 503 }
      );
    }
    const duplicate = String(e?.message || '').toLowerCase().includes('duplicate') || String(e?.code || '') === '23505';
    const diagnostic = duplicate ? 'البريد مستخدم بالفعل' : `تعذر إنشاء الحساب: ${e?.message || 'خطأ في الاتصال بقاعدة البيانات'}`;
    return NextResponse.json({ success: false, message: diagnostic }, { status: duplicate ? 409 : 500 });
  }
}
