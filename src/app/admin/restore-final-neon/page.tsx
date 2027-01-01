'use client';
import { useState } from 'react';
const host = 'الهدف النهائي المعتمد في إعداد الخادم — ليس قاعدة Preview';
export default function RestoreNeonPage() {
  const [adminKey, setAdminKey] = useState('');
  const [password, setPassword] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState('');
  const field = 'w-full bg-slate-950 border border-slate-600 rounded-xl p-3 text-white';
  async function restore(event: React.FormEvent) {
    event.preventDefault();
    if (!file || !confirmed || done) return;
    if (file.size > 3 * 1024 * 1024) { setNotice('الملف أكبر من الحد الآمن.'); return; }
    if (!window.confirm('سيتم إنشاء جداول ونسخ بيانات كل الحسابات إلى قاعدة Neon الفارغة المحددة فقط. اتصال الموقع سيظل على Supabase. هل تواصل؟')) return;
    setBusy(true); setNotice('جارٍ فحص النسخة واستعادتها ومقارنة الصفوف… لا تعِد الضغط.');
    try {
      const response = await fetch('/api/admin/restore-final-neon', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminKey, password, backup: await file.text(), confirm: 'RESTORE FINAL EMPTY GOLD NEON' }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || 'تعذّر تأكيد النتيجة. لا تكرر العملية قبل المراجعة.');
      setNotice(`نجحت الاستعادة ومقارنة كل الصفوف في Neon.\nالحسابات: ${result.counts.app_users}\nالسجلات السحابية: ${result.counts.app_user_data}\nاشتراكات الإشعار: ${result.counts.push_subscriptions}\nالفروع المستقلة: ${result.counts.branches}\nاتصال التطبيق لم يتغيّر. يجب التحقق من هذه النتيجة قبل أي تحويل أو فتح للكتابة.`);
      setDone(true); setAdminKey(''); setPassword(''); setFile(null);
    } catch (error) {
      setNotice((error instanceof Error ? error.message : 'انقطع الاتصال؛ نتيجة الاستعادة غير مؤكدة.') + '\nلو انقطع الاتصال أو لم تتأكد النتيجة، لا تعِد المحاولة قبل مراجعة القاعدة.');
    } finally { setBusy(false); }
  }
  return <main dir="rtl" className="min-h-screen bg-slate-950 text-white p-5 pb-20">
    <div className="max-w-xl mx-auto space-y-5">
      <a href="/" className="text-amber-300 underline">العودة للتطبيق / تسجيل الدخول</a>
      <h1 className="text-2xl font-bold">الاستعادة النهائية إلى Neon</h1>
      <p>الأداة معطّلة افتراضياً وتتطلب صيانة التطبيق وتجميد المصدر والتحقق الإداري. تنشئ الجداول وتنسخ بيانات النسخة لكل الحسابات إلى قاعدة نهائية فارغة فقط. لا تحذف أو تستبدل بيانات موجودة، ولا تغيّر اتصال التطبيق.</p>
      <p className="text-sm text-amber-300 break-all" dir="ltr">{host}</p>
      <p className="text-sm text-slate-300">استخدم أحدث نسخة متحقَّق منها. أي تعديلات بعد تاريخ النسخة لن تكون ضمنها. احتفظ بالنسخة وبـSupabase؛ هذه الخطوة ليست تحويلاً للإنتاج ولا ترسل إشعارات.</p>
      <form onSubmit={restore} className="space-y-4">
        <label className="block">نفس مفتاح التصدير الإداري<input className={field} type="password" required minLength={32} maxLength={1024} autoComplete="off" value={adminKey} onChange={e => setAdminKey(e.target.value)} /></label>
        <label className="block">كلمة مرور النسخة المحفوظة<input className={field} type="password" required minLength={16} maxLength={1024} autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label className="block">ملف النسخة المشفّرة<input className="block w-full p-3" type="file" required accept=".goldbackup,application/octet-stream,application/json" onChange={e => setFile(e.target.files?.[0] || null)} /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />أؤكد أن الهدف مشروع حاسبة الذهب الجديد الفارغ وليس saas أو قاعدة سند. أوافق على إنشاء الجداول النهائية ونسخ بيانات النسخة إليه.</label>
        <button disabled={busy || done} className="w-full p-4 rounded-xl bg-amber-500 text-slate-950 font-bold disabled:opacity-40">{busy ? 'جارٍ الاستيراد النهائي…' : done ? 'اكتمل فحص الصفوف' : 'استعادة إلى القاعدة النهائية'}</button>
      </form>
      <p role="status" className="whitespace-pre-wrap text-sm bg-slate-900 p-4 rounded-xl">{notice}</p>
      <p className="text-xs text-slate-400">الاستعادة داخل معاملة واحدة مع مقارنة محتوى كل الصفوف قبل التثبيت. لو القاعدة ليست فارغة تتوقف العملية. يتم إرسال الملف وكلمة مروره لخادم التطبيق عبر HTTPS لفكّه في الذاكرة فقط؛ لا يتم حفظهما في ملفات أو سجلات. لا ترسلهما في المحادثات.</p>
    </div>
  </main>;
}
