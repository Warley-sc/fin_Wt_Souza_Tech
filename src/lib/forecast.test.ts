import { describe, expect, it } from 'vitest'
import { byDate, calendarGrid, projectCash, savingsRate, type DueItem } from './forecast'

const it_ = (date: string, kind: 'receita' | 'despesa', amount: number, id = date + kind): DueItem => ({ id, date, kind, amount, label: 'x', source: 'lancamento' })

describe('taxa de poupança', () => {
  it('(receitas − despesas) ÷ receitas; sem receita fica em branco', () => {
    expect(savingsRate(1000, 800)).toBeCloseTo(20, 6)
    expect(savingsRate(1000, 1200)).toBeCloseTo(-20, 6)
    expect(savingsRate(0, 50)).toBeNull()
  })
})

describe('calendário', () => {
  it('dezembro de 2026 começa numa terça e tem 31 dias', () => {
    const g = calendarGrid('2026-12-01')
    expect(g.every((w) => w.length === 7)).toBe(true)
    expect(g[0].indexOf('2026-12-01')).toBe(2)
    expect(g.flat().filter(Boolean)).toHaveLength(31)
    expect(g.flat().filter(Boolean).at(-1)).toBe('2026-12-31')
  })
  it('fevereiro bissexto tem 29 dias', () => {
    expect(calendarGrid('2028-02-01').flat().filter(Boolean)).toHaveLength(29)
  })
  it('agrupa itens por dia', () => {
    const m = byDate([it_('2026-12-05', 'despesa', 10, 'a'), it_('2026-12-05', 'receita', 5, 'b'), it_('2026-12-06', 'despesa', 1, 'c')])
    expect(m.get('2026-12-05')).toHaveLength(2)
    expect(m.get('2026-12-06')).toHaveLength(1)
  })
})

describe('projeção de caixa', () => {
  const today = '2026-12-11'
  it('parte do saldo confirmado e soma o previsto de cada mês, acumulando', () => {
    const p = projectCash(1000, [it_('2026-12-20', 'despesa', 300), it_('2027-01-05', 'receita', 500), it_('2027-01-10', 'despesa', 100)], today, 3)
    expect(p.months.map((m) => m.month)).toEqual(['2026-12-01', '2027-01-01', '2027-02-01'])
    expect(p.months.map((m) => m.end)).toEqual([700, 1100, 1100])
  })
  it('vencidos e pendentes entram no primeiro mês e aparecem à parte', () => {
    const p = projectCash(100, [it_('2026-12-01', 'despesa', 40), it_('2026-12-02', 'receita', 10)], today, 2)
    expect(p.overdueOut).toBe(40); expect(p.overdueIn).toBe(10)
    expect(p.months[0]).toMatchObject({ income: 10, expense: 40, net: -30, end: 70 })
  })
  it('ignora o que está depois do horizonte e não acumula erro de centavos', () => {
    const p = projectCash(0.1, [it_('2027-06-01', 'despesa', 999), it_('2026-12-12', 'receita', 0.2)], today, 2)
    expect(p.months.at(-1)!.end).toBe(0.3)
  })
  it('o dia de hoje conta como previsto, não como atrasado', () => {
    expect(projectCash(0, [it_(today, 'despesa', 5)], today, 1).overdueOut).toBe(0)
  })
})
