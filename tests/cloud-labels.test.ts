import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Settings cloud labels are provider-neutral', () => {
  const source = readFileSync('src/components/screens/SettingsScreen.tsx', 'utf8');
  assert.ok(source.includes('الحفظ السحابي مفعّل'));
  assert.ok(source.includes('حفظ ومزامنة البيانات سحابياً'));
  assert.ok(!source.includes('Supabase هو النسخة الأساسية'));
  assert.ok(!source.includes('حفظ ومزامنة البيانات على Supabase'));
});

test('Branch and notification messages do not name the old provider', () => {
  for (const [path, oldText] of [
    ['src/components/settings/BranchesSection.tsx', 'تمت إضافة الفرع — سيُزامَن مع Supabase'],
    ['src/components/settings/BranchesSection.tsx', 'الفروع تُحفظ مع بيانات حسابك وتُزامَن مع Supabase،'],
    ['src/app/api/branches/route.ts', 'تعذر حفظ الفروع في Supabase'],
    ['src/core/systemNotify.ts', 'جدول الاشتراكات غير منشأ في Supabase'],
  ]) assert.ok(!readFileSync(path, 'utf8').includes(oldText), path);
});
