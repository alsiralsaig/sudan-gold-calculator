'use client';

import { useState } from 'react';

function bytes(value: string): ArrayBuffer {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0)).buffer;
}

async function verifyFile(file: Blob, password: string) {
  if (file.size > 4 * 1024 * 1024) throw new Error('حجم الملف أكبر من الحد المدعوم.');
  const envelope = JSON.parse(await file.text());
  if (envelope.format !== 'gold-encrypted-backup' || envelope.version !== 1 ||
    envelope.kdf !== 'PBKDF2-SHA256' || envelope.iterations !== 600000 || envelope.cipher !== 'AES-256-GCM') {
    throw new Error('صيغة النسخة غير مدعومة.');
  }
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(envelope.salt), iterations: envelope.iterations },
    material, { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
  );
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(envelope.iv), tagLength: 128 }, key, bytes(envelope.ciphertext));
  } catch { throw new Error('كلمة مرور النسخة غير صحيحة أو الملف تالف.'); }
  const snapshot = JSON.parse(new TextDecoder().decode(plain));
  if (snapshot.format !== 'gold-logical-rows' || snapshot.version !== 1 || !snapshot.tables || !snapshot.counts) {
    throw new Error('محتوى النسخة غير مدعوم.');
  }
  for (const table of ['app_users', 'app_user_data', 'push_subscriptions']) {
    if (!Array.isArray(snapshot.tables[table]) || snapshot.tables[table].length !== snapshot.counts[table]) {
      throw new Error('النسخة ناقصة أو أعدادها غير متطابقة.');
    }
  }
  for (const [table, rows] of Object.entries(snapshot.tables)) {
    if (!Array.isArray(rows) || rows.length !== snapshot.counts[table]) throw new Error('أعداد غير متطابقة.');
  }
  return `تم فك التشفير والتحقق من البنية والأعداد محلياً: ${snapshot.counts.app_users} حسابات، ${snapshot.counts.app_user_data} سجلات سحابية، ${snapshot.counts.push_subscriptions} اشتراكات إشعار. هذا ليس اختبار استعادة في Neon.`;
}

export default function BackupPage() {
  const [adminKey, setAdminKey] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [checked, setChecked] = useState(false);
  const [ready, setReady] = useState<{ url: string; name: string } | null>(null);
  const field = 'w-full rounded-xl border border-slate-600 bg-slate-950 p-3 text-white';

  async function exportBackup(event: React.FormEvent) {
    event.preventDefault();
    if (!checked || password.length < 16 || password !== confirm) {
      setNotice('أكد إيقاف التعديلات، واستخدم كلمة مرور من 16 حرفاً على الأقل مع تأكيد مطابق.'); return;
    }
    setBusy(true); setNotice('جارٍ قراءة النسخة وتشفيرها ثم فحصها محلياً…');
    if (ready) { URL.revokeObjectURL(ready.url); setReady(null); }
    try {
      const response = await fetch('/api/admin/backup', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminKey, password }),
      });
      if (!response.ok) {
        const result = await response.json(); throw new Error(result.message || 'فشل التصدير.');
      }
      const blob = await response.blob();
      const result = await verifyFile(blob, password);
      setReady({ url: URL.createObjectURL(blob), name: `gold-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.goldbackup` });
      setNotice(result + ' اضغط تنزيل النسخة، واحفظ كلمة مرورها منفصلة.');
      setAdminKey(''); setPassword(''); setConfirm('');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'تعذّر التصدير.'); }
    finally { setBusy(false); }
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-5 pb-20" dir="rtl">
      <div className="max-w-xl mx-auto space-y-5">
        <a href="/" className="text-amber-300 underline">العودة للتطبيق / تسجيل الدخول</a>
        <h1 className="text-2xl font-bold">تصدير إداري مؤقت ومشفّر</h1>
        <p className="text-sm text-slate-300">يشمل كل حسابات التطبيق، وليس حسابك وحده. يلزم تسجيل الدخول ومفتاح إداري مستقل مضبوط في Vercel باسم GOLD_BACKUP_ADMIN_SECRET. لا ترسل المفتاح أو كلمة مرور النسخة في المحادثات.</p>
        <p className="rounded-xl bg-amber-950 p-3 text-amber-200 text-sm">قبل النقل: كل مستخدم يحفظ نسخة من بياناته المحلية ويُكمل المزامنة. أثناء التصدير أوقفوا التعديلات والمزامنة من الأجهزة الأخرى. الفحص بقراءتين متطابقتين لا يساوي لقطة قاعدة بيانات داخل معاملة واحدة، ولا يشمل بيانات محلية لم تصل للسحابة.</p>
        <form onSubmit={exportBackup} className="space-y-4">
          <label className="block">مفتاح التصدير الإداري
            <input className={field} type="password" autoComplete="off" required minLength={32} maxLength={1024} value={adminKey} onChange={e => setAdminKey(e.target.value)} />
          </label>
          <label className="block">كلمة مرور جديدة لتشفير النسخة — احفظها في مكان آمن
            <input className={field} type="password" autoComplete="new-password" required minLength={16} maxLength={1024} value={password} onChange={e => setPassword(e.target.value)} />
          </label>
          <label className="block">تأكيد كلمة مرور النسخة
            <input className={field} type="password" autoComplete="new-password" required minLength={16} maxLength={1024} value={confirm} onChange={e => setConfirm(e.target.value)} />
          </label>
          <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />أكدت المزامنة وأوقفت التعديلات مؤقتاً. أعلم أن النسخة تشمل بيانات الحسابات الحساسة وأن فقد كلمة مرورها يمنع فتحها.</label>
          <button disabled={busy} className="w-full rounded-xl bg-amber-500 p-3 font-bold text-slate-950 disabled:opacity-40">{busy ? 'جارٍ التجهيز…' : 'تجهيز النسخة وفحصها'}</button>
        </form>
        <p role="status" className="text-sm whitespace-pre-wrap">{notice}</p>
        {ready && <a href={ready.url} download={ready.name} className="block rounded-xl bg-emerald-600 p-4 text-center font-bold">تنزيل النسخة المشفّرة — اضغط للحفظ على الهاتف</a>}
        <section className="border-t border-slate-700 pt-5 space-y-3">
          <h2 className="font-bold">فحص الملف بعد تنزيله — بدون رفعه للخادم</h2>
          <p className="text-sm text-slate-400">أدخل كلمة مرور النسخة في الحقل أعلاه ثم اختر الملف المحفوظ. يتم الفحص داخل هاتفك فقط.</p>
          <input type="file" accept=".goldbackup,application/octet-stream,application/json" disabled={busy} onChange={async e => {
            const file = e.target.files?.[0]; if (!file) return;
            setBusy(true);
            try { setNotice(await verifyFile(file, password)); }
            catch (error) { setNotice(error instanceof Error ? error.message : 'فشل الفحص.'); }
            finally { setBusy(false); e.target.value = ''; }
          }} />
        </section>
        <p className="text-xs text-slate-400">الأداة لا تحذف ولا تعدّل البيانات ولا تحوّل الاتصال. الملف تصدير لصفوف التطبيق، وليس نسخة كاملة من مخطط PostgreSQL أو إعدادات المنصة. بعد الانتهاء احذف GOLD_BACKUP_ADMIN_SECRET من Vercel وأعد النشر لتعطيل التصدير.</p>
      </div>
    </main>
  );
}

