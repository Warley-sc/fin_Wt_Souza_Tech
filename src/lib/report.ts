// Junta as linhas que o banco devolveu (report_rows) em números para a tela.
// A soma de verdade é feita no banco; aqui só se agrupa o que já veio por mês e categoria.
export type ReportRow = {
  environment: 'PF' | 'PJ'
  month: string
  kind: 'receita' | 'despesa'
  status: 'pago' | 'pendente'
  category_id: string | null
  category_name: string | null
  total: number | string
}

const cents = (v: number | string) => Math.round(Number(v) * 100)

export type Totals = { income: number; expense: number; result: number; pendingIncome: number; pendingExpense: number }

export function totalsFor(rows: ReportRow[], months: string[]): Totals {
  const set = new Set(months)
  let income = 0
  let expense = 0
  let pendingIncome = 0
  let pendingExpense = 0
  for (const r of rows) {
    if (!set.has(r.month)) continue
    const c = cents(r.total)
    if (r.kind === 'receita') {
      income += c
      if (r.status === 'pendente') pendingIncome += c
    } else {
      expense += c
      if (r.status === 'pendente') pendingExpense += c
    }
  }
  return { income: income / 100, expense: expense / 100, result: (income - expense) / 100, pendingIncome: pendingIncome / 100, pendingExpense: pendingExpense / 100 }
}

export function monthlySeries(rows: ReportRow[], months: string[]): Array<{ month: string; income: number; expense: number }> {
  return months.map((month) => {
    const t = totalsFor(rows, [month])
    return { month, income: t.income, expense: t.expense }
  })
}

export function categoryTotals(rows: ReportRow[], months: string[]): Array<{ id: string; name: string; total: number }> {
  const set = new Set(months)
  const map = new Map<string, { id: string; name: string; cents: number }>()
  for (const r of rows) {
    if (r.kind !== 'despesa' || !set.has(r.month)) continue
    const id = r.category_id ?? 'sem'
    const entry = map.get(id) ?? { id, name: r.category_name ?? 'Sem categoria', cents: 0 }
    entry.cents += cents(r.total)
    map.set(id, entry)
  }
  return [...map.values()]
    .filter((e) => e.cents > 0)
    .sort((a, b) => b.cents - a.cents)
    .map((e) => ({ id: e.id, name: e.name, total: e.cents / 100 }))
}
