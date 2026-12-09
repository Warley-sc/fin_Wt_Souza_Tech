import { describe, expect, it } from 'vitest'
import { allocation, parseDecimal, totals, type Position } from './invest'

const pos = (p: Partial<Position>): Position => ({
  id: 'x', environment: 'PF', name: 'A', ticker: null, kind: 'acao', account_id: 'a', account_name: 'Corretora', active: true,
  quantity: 10, avg_price: 10, cost: 100, last_price: null, quoted_on: null, has_quote: false, market_value: 100, ...p,
})

describe('invest', () => {
  it('lê números em português', () => {
    expect(parseDecimal('10')).toBe('10')
    expect(parseDecimal('10,5')).toBe('10.5')
    expect(parseDecimal('10.5')).toBe('10.5')
    expect(parseDecimal('1.234,56')).toBe('1234.56')
    expect(parseDecimal('1.234.567')).toBe('1234567')
    expect(parseDecimal('0,00012345')).toBe('0.00012345')
    expect(parseDecimal('007')).toBe('7')
  })
  it('recusa inválidos', () => {
    for (const bad of ['', 'abc', '0', '0,00', '-5', '1,2,3', '1e3', '0,123456789']) expect(parseDecimal(bad), bad).toBeNull()
    expect(parseDecimal('12,345', 2)).toBeNull()
  })
  it('totais ignoram posições zeradas e somam sem erro de centavos', () => {
    const t = totals([pos({ market_value: 0.1, cost: 0.05 }), pos({ market_value: 0.2, cost: 0.1 }), pos({ quantity: 0, market_value: 0, cost: 0 })])
    expect(t).toEqual({ market: 0.3, cost: 0.15, result: 0.15, pct: 100 })
    expect(totals([]).pct).toBeNull()
  })
  it('distribuição por classe', () => {
    const a = allocation([pos({ kind: 'fii', market_value: 300 }), pos({ kind: 'acao', market_value: 100 }), pos({ kind: 'fii', market_value: 100 })])
    expect(a).toEqual([{ kind: 'fii', value: 400, pct: 80 }, { kind: 'acao', value: 100, pct: 20 }])
  })
})
