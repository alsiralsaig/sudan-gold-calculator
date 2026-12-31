import test from 'node:test';
import assert from 'node:assert/strict';
import { expenseBelongsToPartner, resolveExpensePartner, relinkExpensesOnPartnerRename } from '../src/core/expensePartner';
import { partnerShares } from '../src/core/accounting';
import type { Expense, Partner } from '../src/types';
const partner: Partner = { id: 'p1', name: 'السر الصائغ', capital: 3325000, profitPercent: 50, phone: '', notes: '' };
const other: Partner = { ...partner, id: 'p2', name: 'أحمد' };
const exp = (id: string, amount: number, more: Partial<Expense> = {}): Expense => ({ id, amount, target: 'اسم قديم', date: '2026-01-01', category: 'مسحوبات شريك', name: 'مصروف', notes: '', ...more });
test('explicit owner survives repeated renaming; no double deduction; archived still counted', () => {
 const expenses = [exp('e1',500000,{partnerId:'p1'}), exp('e2',115000,{partnerId:'p1',archived:true}), exp('g',1300000,{target:'عام'}), exp('a',100000,{partnerId:'p2',target:'أحمد'})];
 const shares = partnerShares([partner, other],expenses,4700943,12238000);
 assert.equal(shares[0].privateExpenses,615000);
 assert.equal(shares[0].privateExpensesCount,2);
 assert.equal(Math.round(partner.capital+shares[0].netShare),4410472);
 assert.equal(shares[1].privateExpenses,100000);
 assert.equal(partnerShares([{...partner,name:'اسم جديد'}],expenses,0,0)[0].privateExpenses,615000);
});
test('legacy exact names remain supported; unknown or duplicate names never guessed', () => {
 assert.ok(expenseBelongsToPartner(exp('e',1,{target:partner.name}),partner));
 assert.equal(resolveExpensePartner(exp('e',1),[partner,other]),undefined);
 assert.equal(resolveExpensePartner(exp('e',1,{target:partner.name}),[partner,{...other,name:partner.name}]),undefined);
 assert.equal(expenseBelongsToPartner(exp('e',1,{partnerId:'p2',target:partner.name}),partner),false);
});
test('rename links known legacy records and preserves locked/archived amounts', () => {
 const rows = [exp('e',615000,{target:partner.name,locked:true,archived:true}),exp('x',1),exp('g',10,{target:'عام',partnerNames:[partner.name]})];
 const next = {...partner,name:'السر الجديد'};
 const changed = relinkExpensesOnPartnerRename(rows,partner,next);
 assert.equal(changed[0].partnerId,partner.id);
 assert.equal(changed[0].target,next.name);
 assert.equal(changed[0].amount,615000);
 assert.equal(changed[0].locked,true);
 assert.equal(changed[1],rows[1]);
 assert.deepEqual(changed[2].partnerNames,[next.name]);
 assert.equal(rows[0].target,partner.name);
});
test('explicit reselection repairs old record without adding a second expense', () => {
 const old = exp('e',615000);
 const fixed = {...old,partnerId:partner.id,target:partner.name};
 assert.equal(fixed.id,old.id);
 assert.equal(resolveExpensePartner(fixed,[partner]),partner);
 assert.equal(partnerShares([partner],[fixed],0,0)[0].privateExpenses,615000);
});
