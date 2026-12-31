import type { Expense, Partner } from '../types';

/** Explicit IDs win. Legacy records match exact names only, never fuzzy guesses. */
export function expenseBelongsToPartner(expense: Expense, partner: Partner): boolean {
  if (expense.partnerId) return expense.partnerId === partner.id;
  return Boolean(expense.target && expense.target !== 'عام' && expense.target === partner.name);
}

export function resolveExpensePartner(expense: Expense, partners: Partner[]): Partner | undefined {
  if (expense.partnerId) return partners.find(p => p.id === expense.partnerId);
  if (!expense.target || expense.target === 'عام') return undefined;
  const matches = partners.filter(p => p.name === expense.target);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Preserve known links on rename; unknown old names need explicit user selection. */
export function relinkExpensesOnPartnerRename(expenses: Expense[], previous: Partner, next: Partner): Expense[] {
  return expenses.map(expense => {
    const own = expenseBelongsToPartner(expense, previous);
    const names = expense.partnerNames;
    const renamedGeneral = names?.includes(previous.name) && previous.name !== next.name;
    if (!own && !renamedGeneral) return expense;
    return {
      ...expense,
      ...(own ? { partnerId: next.id, target: next.name } : {}),
      ...(renamedGeneral ? { partnerNames: [...new Set(names!.map(n => n === previous.name ? next.name : n))] } : {}),
      updatedAt: new Date().toISOString(),
    };
  });
}
