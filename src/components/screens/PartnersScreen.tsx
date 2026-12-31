import { expenseBelongsToPartner } from '../../core/expensePartner';
import React, { useState } from 'react';
import {
  Users,
  Plus,
  Edit2,
  Trash2,
  Calculator
} from 'lucide-react';
import { ArchiveShortcut } from '../common/ArchiveShortcut';
import { useGoldStore } from '../../context/GoldStoreContext';
import { SmartSearchBar } from '../common/SmartSearchBar';
import { smartMatch } from '../../core/globalSearch';
import { StickyActionBar } from '../layout/StickyActionBar';
import { fmtMoney, fmtNum, kCurrency, formatInvoiceDate as formatShortDate } from '../../core/format';
import { accountingExpenses, allocateGeneralExpenses, profitDisplay } from '../../core/accounting';
import { Partner } from '../../types';
import { useBackClose } from '../../lib/backStack';

export const PartnersScreen: React.FC = () => {
  const {
    partners,
    totalCapital,
    netProfit,
    generalExpenses,
    privateExpenses,
    totalProfitPercent,
    addPartner,
    updatePartner,
    archivePartner,
    expenses,
  } = useGoldStore();

  /**
   * المنصرفات الداخلة في الحساب: الحيّ + المؤرشف — كل سجل مرة واحدة.
   * الأرشفة لا تُلغي الخصم (الفلوس اتصرفت فعلاً)، ولا تُضاعفه.
   */
  const calcExpenses = React.useMemo(() => accountingExpenses(expenses), [expenses]);

  // الربح ما ينفعش يظهر بالسالب: السالب = «خسارة» وتظهر موجبة
  const profitView = profitDisplay({ netProfit });
  /**
   * المنصرفات العامة تتوزّع على الشركاء بنفس نظام المنصرف الخاص:
   * كل منصرف عام يتحدد عليه شريك أو أكتر بالاسم، والمبلغ يُخصم من مستحق كل واحد.
   */
  const generalByPartner = allocateGeneralExpenses(calcExpenses, partners);

  /**
   * كل منصرف عام (حيّ أو مؤرشف) مع نصيب كل شريك منه — نفس منطق
   * allocateGeneralExpenses لكن مع الاحتفاظ بمصدر كل رقم للعرض.
   */
  const generalExpenseSources = React.useMemo(() => {
    const activePartners = partners.filter((x) => !x.archived);
    return calcExpenses
      .filter((e) => (!e.target || e.target === 'عام') && !e.locked)
      .map((e) => {
        const share = allocateGeneralExpenses([e], activePartners);
        return { id: e.id, name: e.name, amount: e.amount, date: e.date, archived: Boolean(e.archived), byPartner: share };
      });
  }, [calcExpenses, partners]);

  const [partnerQuery, setPartnerQuery] = useState('');
  /** الشريك المفتوح عليه تفصيل الحساب */
  const [breakdownFor, setBreakdownFor] = useState<string | null>(null);
  const visiblePartners = partners
    .filter((p) => !p.archived)
    .filter((p) =>
      smartMatch(partnerQuery, {
        texts: [p.name, p.notes],
        phones: [p.phone],
        amounts: [p.capital, p.profitPercent],
      })
    );

  const [showAddModal, setShowAddModal] = useState(false);
  /** تعديل جماعي لنسبة الربح — مودال بدل prompt */
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [bulkPercent, setBulkPercent] = useState('');
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);

  const [name, setName] = useState('');
  const [capital, setCapital] = useState('');
  const [profitPercent, setProfitPercent] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  // زر الرجوع في التلفون يقفل النوافذ بدل الخروج من التطبيق
  useBackClose(showAddModal, () => setShowAddModal(false));
  useBackClose(showBulkEdit, () => setShowBulkEdit(false));

  const handleOpenAdd = () => {
    setName('');
    setCapital('');
    setProfitPercent('0');
    setPhone('');
    setNotes('');
    setEditingPartner(null);
    setShowAddModal(true);
  };

  const handleOpenEdit = (p: Partner) => {
    setName(p.name);
    setCapital(p.capital.toString());
    setProfitPercent(p.profitPercent.toString());
    setPhone(p.phone);
    setNotes(p.notes);
    setEditingPartner(p);
    setShowAddModal(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingPartner) {
      updatePartner({
        ...editingPartner,
        name: name.trim(),
        capital: parseFloat(capital) || 0,
        profitPercent: parseFloat(profitPercent) || 0,
        phone: phone.trim(),
        notes: notes.trim(),
      });
    } else {
      addPartner({
        name: name.trim(),
        capital: parseFloat(capital) || 0,
        profitPercent: parseFloat(profitPercent) || 0,
        phone: phone.trim(),
        notes: notes.trim(),
      });
    }
    setShowAddModal(false);
  };

  const handleBulkPartnerEdit = () => { setBulkPercent(''); setShowBulkEdit(true); };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
          <div className="mb-4 bg-slate-900 border border-amber-500/20 rounded-2xl p-3 space-y-2">
            <div className="text-[11px] text-slate-400">إجراءات الصفحة على الشركاء الظاهرين فقط</div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => { if (confirm('أرشفة كل الشركاء الظاهرين؟')) visiblePartners.forEach(p => archivePartner(p.id)); }} className="py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-black">أرشفة الكل</button>
              <button onClick={handleBulkPartnerEdit} className="py-2 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[11px] font-black">تعديل الكل</button>
            </div>
          </div>


      {/* TOP SUMMARY CARD WITH STACKED TITLES AND NUMBER UNDERNEATH */}
      <div className="bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-950 p-5 sm:p-6 rounded-3xl border-2 border-amber-500/50 shadow-2xl space-y-5">

        {/* Header Total Capital */}
        <div className="text-center space-y-1">
          <span className="text-xs text-slate-400 font-bold block">إجمالي رأس المال للشركاء</span>
          <div className="text-2xl sm:text-3xl font-black text-amber-400 font-mono tracking-tight">
            {fmtMoney(totalCapital)}
          </div>
        </div>

        <div className="h-px bg-slate-800" />

        {/* 4 COLUMNS ROW: STACKED TITLES ("صافي\nالربح", "منصرفات\nعامة", "منصرفات\nخاصة", "نسب\nالربح") */}
        <div className="grid grid-cols-4 items-center justify-between text-center divide-x divide-x-reverse divide-slate-800">

          {/* Col 1: صافي الربح */}
          <div className="px-1 sm:px-2 space-y-1">
            <div className="text-[11px] sm:text-xs font-black text-slate-300 leading-tight">
              <div>صافي</div>
              <div>الربح</div>
            </div>
            <div
              className={`text-xs sm:text-sm font-black font-mono truncate ${
                profitView.kind === 'loss' ? 'text-rose-400' : 'text-emerald-400'
              }`}
              title={profitView.note}
            >
              {profitView.kind === 'loss' ? `خسارة ${fmtNum(profitView.amount)}` : fmtNum(profitView.amount)}
            </div>
          </div>

          {/* Col 2: منصرفات عامة */}
          <div className="px-1 sm:px-2 space-y-1">
            <div className="text-[11px] sm:text-xs font-black text-slate-300 leading-tight">
              <div>منصرفات</div>
              <div>عامة</div>
            </div>
            <div className="text-xs sm:text-sm font-black font-mono text-amber-400 truncate">
              {fmtNum(generalExpenses)}
            </div>
          </div>

          {/* Col 3: منصرفات خاصة */}
          <div className="px-1 sm:px-2 space-y-1">
            <div className="text-[11px] sm:text-xs font-black text-slate-300 leading-tight">
              <div>منصرفات</div>
              <div>خاصة</div>
            </div>
            <div className="text-xs sm:text-sm font-black font-mono text-cyan-400 truncate">
              {fmtNum(privateExpenses)}
            </div>
          </div>

          {/* Col 4: نسب الربح */}
          <div className="px-1 sm:px-2 space-y-1">
            <div className="text-[11px] sm:text-xs font-black text-slate-300 leading-tight">
              <div>نسب</div>
              <div>الربح</div>
            </div>
            <div className={`text-xs sm:text-sm font-black font-mono truncate ${totalProfitPercent === 100 ? 'text-emerald-400' : 'text-amber-400'}`}>
              {totalProfitPercent.toFixed(1)}%
            </div>
          </div>

        </div>

      </div>

      {/* عدسة البحث بين الشركاء */}
      <SmartSearchBar
        value={partnerQuery}
        onChange={setPartnerQuery}
        placeholder="ابحث بين الشركاء: اسم، هاتف، رأس المال، نسبة الربح..."
      />
      <ArchiveShortcut kind="partner" />

      {/* Header and Add Partner Action */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-amber-500/20 text-amber-400 rounded-xl border border-amber-500/40">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-white">قائمة الشركاء والمستحقات</h3>
            <p className="text-[11px] text-slate-400">
              حساب نصيب كل شريك من الأرباح، بعد خصم منصرفاته الخاصة ونصيبه من المنصرفات العامة
            </p>
          </div>
        </div>

      </div>

      {/* Partners Cards List */}
      <div className="space-y-4">
        {visiblePartners.length === 0 && (
          <div className="bg-slate-900 border border-dashed border-slate-700 rounded-3xl py-12 text-center text-slate-500 text-sm">
            لا يوجد شريك مطابق للبحث
          </div>
        )}
        {visiblePartners.map((p) => {
          // Partner share of profit
          const profitShare = (netProfit * p.profitPercent) / 100;
          // المنصرفات الخاصة (مسحوبات الشريك باسمه)
          /*
           * قاعدة التاجر: المؤرشف يفضل مخصوماً (الفلوس اتصرفت فعلاً)، والممنوع
           * فقط أن يُخصم مرتين. لذلك **لا فلتر أرشيف هنا** — نفس قاعدة
           * core/accounting.ts بالظبط (كل سجل يدخل مرة واحدة).
           * والمطابقة بالجهة (target) فقط — شرط e.name === p.name كان يخصم
           * أي مصروف بيانُه نفس اسم الشريك، وهو بيان لا جهة.
           */
          const partnerExpenses = calcExpenses
            .filter((e) => expenseBelongsToPartner(e, p))
            .reduce((sum, e) => sum + e.amount, 0);
          // نصيبه من المنصرفات العامة المحدّد عليها اسمه
          const partnerGeneral = generalByPartner[p.name] || 0;
          // Net entitlement
          const netEntitlement = p.capital + profitShare - partnerExpenses - partnerGeneral;

          // مصادر كل رقم: عشان المستخدم يشوف التفاصيل مش رقم مجهول
          const privateSources = calcExpenses
            .filter((e) => expenseBelongsToPartner(e, p) && !e.locked)
            .sort((a, b) => (a.date < b.date ? 1 : -1));
          const archivedOnPartner = expenses.filter((e) => e.archived && expenseBelongsToPartner(e, p)).length;
          const lockedOnPartner = expenses.filter((e) => e.locked && expenseBelongsToPartner(e, p)).length;
          const generalSources = generalExpenseSources
            .map((g) => ({ ...g, share: g.byPartner[p.name] || 0 }))
            .filter((g) => g.share > 0);

          return (
            <div
              key={p.id}
              className="bg-slate-900/90 border border-slate-800 hover:border-amber-500/60 rounded-3xl p-5 shadow-lg space-y-4 transition-all"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-extrabold text-base text-white">{p.name}</h4>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                    <span className="px-2.5 py-0.5 bg-amber-500/20 text-amber-300 font-bold rounded-lg border border-amber-500/30">
                      رأس المال: {fmtNum(p.capital)} {kCurrency}
                    </span>
                    <span className="px-2.5 py-0.5 bg-slate-800 text-slate-300 font-bold rounded-lg border border-slate-700">
                      نسبة الربح: {p.profitPercent}%
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setBreakdownFor(breakdownFor === p.id ? null : p.id)}
                    className={`p-2 rounded-xl transition-colors ${
                      breakdownFor === p.id ? 'bg-cyan-500/25 text-cyan-200' : 'bg-slate-800 hover:bg-slate-700 text-cyan-400'
                    }`}
                    title="تفصيل الحساب خطوة بخطوة"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleOpenEdit(p)}
                    className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-xl transition-colors"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`أرشفة الشريك (${p.name})؟ يظهر بعدين في الأرشيف.`)) {
                        archivePartner(p.id);
                      }
                    }}
                    className="p-2 bg-slate-800 hover:bg-rose-900/40 text-rose-400 rounded-xl transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Financial Breakdown Table for Partner */}
              <div className="grid grid-cols-4 gap-1.5 bg-slate-950 p-3 rounded-2xl border border-slate-800/80 text-center text-xs">
                <div>
                  <span className="text-[9px] text-slate-400 block leading-tight">
                    {profitShare < 0 ? 'نصيب الخسارة' : 'نصيب الأرباح'}
                  </span>
                  <span className={`font-mono font-black text-[11px] ${profitShare >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {fmtNum(Math.abs(profitShare))}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] text-cyan-300/80 block leading-tight">منصرفات خاصة</span>
                  <span className="font-mono font-black text-[11px] text-cyan-400">
                    {fmtNum(partnerExpenses)}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] text-amber-300/80 block leading-tight">منصرفات عامة</span>
                  <span
                    className="font-mono font-black text-[11px] text-amber-400"
                    title={`نصيب ${p.name} من المنصرفات العامة`}
                  >
                    {fmtNum(partnerGeneral)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">صافي المستحق</span>
                  <span className={`font-mono font-black ${netEntitlement >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {fmtNum(netEntitlement)}
                  </span>
                </div>
              </div>

              {/*
                * «الأرقام ما حقيقية» — من هنا يشوف التاجر كل قرش:
                * المعادلة + كل منصرف دخل فيها + المؤرشف المستبعد عدده.
                */}
              {breakdownFor === p.id && (
                <div className="space-y-2.5 bg-slate-950 border border-cyan-500/30 rounded-2xl p-3 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-cyan-300">تفصيل حساب {p.name}</span>
                    <button onClick={() => setBreakdownFor(null)} className="text-slate-400 hover:text-white">✕</button>
                  </div>

                  {/* المعادلة */}
                  <div className="space-y-1 font-mono">
                    <div className="flex justify-between text-slate-300">
                      <span>رأس المال</span><span className="text-amber-300">{fmtNum(p.capital)}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>+ نصيب الأرباح ({p.profitPercent}% × {fmtNum(netProfit)})</span>
                      <span className="text-emerald-300">{fmtNum(profitShare)}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>− منصرفات خاصة ({privateSources.length})</span>
                      <span className="text-cyan-300">{fmtNum(partnerExpenses)}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>− حصته من المنصرفات العامة</span>
                      <span className="text-amber-300">{fmtNum(partnerGeneral)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-800 pt-1 font-black">
                      <span className="text-white">= صافي المستحق</span>
                      <span className={netEntitlement >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{fmtNum(netEntitlement)}</span>
                    </div>
                  </div>

                  {/* المصروفات الخاصة الداخلة في الخصم — بالاسم والتاريخ */}
                  <div className="space-y-1">
                    <div className="text-cyan-300 font-black">المنصرفات الخاصة المحسوبة:</div>
                    {privateSources.length === 0 ? (
                      <div className="text-slate-500">لا توجد منصرفات مسجّلة على هذا الشريك.</div>
                    ) : (
                      privateSources.map((e) => (
                        <div key={e.id} className="flex justify-between gap-2 text-slate-300">
                          <span className="truncate">
                            • {e.name || 'بدون بيان'}{' '}
                            <span className="text-slate-500">({formatShortDate(e.date)})</span>
                            {e.archived && <span className="text-[9px] text-slate-500"> [مؤرشف ✓ محسوب]</span>}
                          </span>
                          <span className="font-mono text-cyan-300 shrink-0">{fmtNum(e.amount)}</span>
                        </div>
                      ))
                    )}
                  </div>

                  {/* المصروفات العامة التي يتحمّلها */}
                  <div className="space-y-1">
                    <div className="text-amber-300 font-black">المنصرفات العامة المتحمّلها:</div>
                    {generalSources.length === 0 ? (
                      <div className="text-slate-500">لا يوجد منصرف عام منسوب لهذا الشريك.</div>
                    ) : (
                      generalSources.map((g) => (
                        <div key={g.id} className="flex justify-between gap-2 text-slate-300">
                          <span className="truncate">
                            • {g.name || 'بدون بيان'}{' '}
                            <span className="text-slate-500">
                              إجمالي {fmtNum(g.amount)} ← نصيبه {fmtNum(g.share)}
                            </span>
                            {g.archived && <span className="text-[9px] text-slate-500"> [مؤرشف ✓ محسوب]</span>}
                          </span>
                          <span className="font-mono text-amber-300 shrink-0">{fmtNum(g.share)}</span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="text-[10px] text-slate-500 leading-relaxed border-t border-slate-800 pt-1.5">
                    كل مصروف يُحسب مرة واحدة فقط، ومهما اتأرشف يفضل مخصوماً — منها {archivedOnPartner} مصروف
                    مؤرشف على هذا الشريك، مخصوم ولا يتشال.
                    {lockedOnPartner > 0 && ` ومنها ${lockedOnPartner} حُذف من الأرشيف وخصمه باقٍ.`}
                  </div>
                </div>
              )}

              {p.notes && (
                <p className="text-xs text-slate-400 bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/60">
                  {p.notes}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Add / Edit Partner Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSave}
            className="bg-slate-900 border-2 border-amber-500/60 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl text-white animate-in zoom-in-95"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-extrabold text-base text-amber-400">
                {editingPartner ? 'تعديل بيانات الشريك' : 'إضافة شريك جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-bold mb-1">اسم الشريك</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: السر الصائغ"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">رأس المال ({kCurrency})</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={capital}
                    onChange={(e) => setCapital(e.target.value)}
                    placeholder="0"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white focus:outline-none focus:border-amber-400 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">نسبة الربح (%)</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={profitPercent}
                    onChange={(e) => setProfitPercent(e.target.value)}
                    placeholder="50"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white focus:outline-none focus:border-amber-400 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">رقم الهاتف (اختياري)</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+249..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white focus:outline-none focus:border-amber-400 font-mono"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">ملاحظات</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="أي تفاصيل إضافية..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 pt-3">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="flex-1 py-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 text-slate-950 font-black rounded-xl text-xs shadow-md"
              >
                حفظ الشريك
              </button>
            </div>
          </form>
        </div>
      )}

      {/* شريط ثابت: ملخص الشركاء + زر إضافة شريك */}
      <StickyActionBar
        stats={[
          { label: 'رأس المال', value: fmtNum(totalCapital), tone: 'amber' },
          {
            label: profitView.kind === 'loss' ? 'صافي الخسارة' : 'صافي الأرباح',
            value: fmtNum(profitView.amount),
            tone: profitView.kind === 'loss' ? 'rose' : 'emerald',
          },
          { label: 'مجموع النسب', value: `${totalProfitPercent}%`, tone: totalProfitPercent === 100 ? 'emerald' : 'amber' },
          { label: 'الشركاء', value: String(visiblePartners.length), tone: 'slate' },
        ]}
        columns={4}
        hint={
          profitView.note
            ? profitView.note
            : totalProfitPercent !== 100 && visiblePartners.length > 0
              ? `تنبيه: مجموع نسب الشركاء ${totalProfitPercent}% وليس 100%`
              : undefined
        }
        actions={[{ label: 'إضافة شريك', onClick: handleOpenAdd, icon: Plus, tone: 'amber' }]}
      />
      {/* تعديل جماعي لنسبة ربح الشركاء الظاهرين */}
      {showBulkEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4" dir="rtl">
          <form onSubmit={(e) => { e.preventDefault(); const v = parseFloat(bulkPercent); if (!isNaN(v)) visiblePartners.forEach(p2 => updatePartner({ ...p2, profitPercent: v, updatedAt: new Date().toISOString() })); setShowBulkEdit(false); }} className="bg-slate-900 border-2 border-blue-500/50 rounded-3xl p-5 max-w-sm w-full space-y-4">
            <div className="flex justify-between items-center"><h3 className="font-black text-blue-300">نسبة ربح الشركاء الظاهرين ({visiblePartners.length})</h3><button type="button" onClick={() => setShowBulkEdit(false)} className="text-slate-400 text-xl">✕</button></div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">النسبة الجديدة لكل الشركاء (%)</label>
              <input type="number" inputMode="decimal" value={bulkPercent} onChange={(e) => setBulkPercent(e.target.value)} placeholder="مثال: 50" className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-blue-500" />
            </div>
            <button className="w-full py-3 rounded-xl bg-blue-500 text-slate-950 font-black">حفظ النسبة للكل</button>
          </form>
        </div>
      )}
    </div>
  );
};
