// Cartão de crédito e parcelas. O banco é quem decide de verdade (função card_due_date);
// estas contas só servem para mostrar a prévia no formulário e agrupar faturas.
const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate()
const ymd = (y: number, m0: number, d: number) => {
  const dt = new Date(Date.UTC(y, m0, 1))
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(Math.min(d, lastDay(dt.getUTCFullYear(), dt.getUTCMonth())))}`
}

// Vencimento da fatura em que a compra cai.
export function cardDueDate(closingDay: number, dueDay: number, purchase: string): string {
  const y = Number(purchase.slice(0, 4))
  const m0 = Number(purchase.slice(5, 7)) - 1
  const day = Number(purchase.slice(8, 10))
  const closeMonth = day > Math.min(closingDay, lastDay(y, m0)) ? m0 + 1 : m0
  const dueMonth = dueDay <= closingDay ? closeMonth + 1 : closeMonth
  return ymd(y, dueMonth, dueDay)
}

// Soma n meses ao vencimento mantendo o dia (31 de jan -> 28 de fev -> 31 de mar).
export function addMonthsKeepDay(date: string, n: number): string {
  return ymd(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + n, Number(date.slice(8, 10)))
}

// R$ 100 em 3 = 33,34 + 33,33 + 33,33 (a sobra de centavos vai para as primeiras).
export function splitInstallments(totalCents: number, n: number): number[] {
  const base = Math.floor(totalCents / n)
  const extra = totalCents % n
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0))
}

export type Instalment = {
  id: string
  environment: 'PF' | 'PJ'
  transaction_id: string
  description: string
  purchase_on: string
  account_id: string
  account_name: string
  account_kind: 'cartao' | 'a_pagar' | 'emprestimo'
  number: number
  total_count: number
  due_on: string
  amount: number
  payment_transaction_id: string | null
  paid_on: string | null
  principal: number // parte que abate a dívida (o resto é juros)
}

export type Statement = { key: string; account_id: string; account_name: string; due_on: string; items: Instalment[]; total: number; paid: boolean }

// Agrupa parcelas em faturas: mesmo cartão e mesmo vencimento.
export function groupStatements(list: Instalment[]): Statement[] {
  const map = new Map<string, Statement>()
  for (const i of list) {
    const paid = i.payment_transaction_id !== null
    const key = `${i.account_id}|${i.due_on}|${paid ? 'p' : 'a'}`
    const s = map.get(key) ?? { key, account_id: i.account_id, account_name: i.account_name, due_on: i.due_on, items: [], total: 0, paid }
    s.items.push(i)
    s.total = (Math.round(s.total * 100) + Math.round(i.amount * 100)) / 100
    map.set(key, s)
  }
  return [...map.values()].sort((a, b) => a.due_on.localeCompare(b.due_on) || a.account_name.localeCompare(b.account_name))
}

// Gastos por mês: no cartão de crédito x no débito (só despesas).
export type CreditDebitMonth = { month: string; credit: number; debit: number; cash: number }
export function creditVsDebit(
  list: Array<{ kind: string; occurred_on: string; amount: number; account_id: string | null; payment_method: string | null }>,
  cardIds: Set<string>,
  months: string[],
  cashIds: Set<string> = new Set(),
): CreditDebitMonth[] {
  const cents = (v: number) => Math.round(v * 100)
  const rows = months.map((month) => ({ month, credit: 0, debit: 0, cash: 0 }))
  for (const t of list) {
    if (t.kind !== 'despesa') continue
    const row = rows.find((r) => r.month === `${t.occurred_on.slice(0, 7)}-01`)
    if (!row) continue
    if (t.account_id && cardIds.has(t.account_id)) row.credit += cents(t.amount)
    else if (t.payment_method && /d[eé]bito/i.test(t.payment_method)) row.debit += cents(t.amount)
    else if ((t.account_id && cashIds.has(t.account_id)) || (t.payment_method && /dinheiro/i.test(t.payment_method))) row.cash += cents(t.amount)
  }
  return rows.map((r) => ({ month: r.month, credit: r.credit / 100, debit: r.debit / 100, cash: r.cash / 100 }))
}
