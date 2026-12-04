import { describe, expect, it } from 'vitest'
import { categoryTotals, monthlySeries, totalsFor, type ReportRow } from './report'

const row = (o: Partial<ReportRow>): ReportRow => ({
  environment: 'PF', month: '2026-11-01', kind: 'despesa', status: 'pago', category_id: 'c1', category_name: 'Alimentação', total: 0, ...o,
})

const rows: ReportRow[] = [
  row({ total: '100.10' }),
  row({ total: '0.20', category_id: 'c2', category_name: 'Transporte', status: 'pendente' }),
  row({ kind: 'receita', category_id: 'c9', category_name: 'Salário', total: 7000 }),
  row({ month: '2026-10-01', total: 50 }),
]

describe('relatório', () => {
  it('soma receitas, despesas e pendências do período', () => {
    expect(totalsFor(rows, ['2026-11-01'])).toEqual({ income: 7000, expense: 100.3, result: 6899.7, pendingIncome: 0, pendingExpense: 0.2 })
    expect(totalsFor(rows, ['2026-10-01', '2026-11-01']).expense).toBe(150.3)
  })
  it('série mensal mantém os meses sem movimento', () => {
    expect(monthlySeries(rows, ['2026-09-01', '2026-10-01'])).toEqual([
      { month: '2026-09-01', income: 0, expense: 0 },
      { month: '2026-10-01', income: 0, expense: 50 },
    ])
  })
  it('categorias só de despesa, da maior para a menor', () => {
    expect(categoryTotals(rows, ['2026-11-01'])).toEqual([
      { id: 'c1', name: 'Alimentação', total: 100.1 },
      { id: 'c2', name: 'Transporte', total: 0.2 },
    ])
  })
  it('despesa sem categoria vira "Sem categoria"', () => {
    expect(categoryTotals([row({ category_id: null, category_name: null, total: 9 })], ['2026-11-01'])).toEqual([{ id: 'sem', name: 'Sem categoria', total: 9 }])
  })
})
