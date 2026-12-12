import { describe, expect, it } from 'vitest'
import { dividendYield12m, simulateContribution, twelveMonthsBefore, type Distribution } from './invest'

const d = (date: string, per: number, sec = 'a'): Distribution => ({
  id: date + sec, security_id: sec, security_name: 'X', ticker: null, pay_date: date, per_share: per, quantity: 100, total: per * 100, status: 'pago', transaction_id: 't' + date,
})

describe('dividend yield 12 meses', () => {
  it('soma só o último ano, só do ativo, e divide pela cotação', () => {
    const list = [d('2026-11-15', 0.09), d('2026-10-15', 0.09), d('2025-12-10', 0.5), d('2025-12-11', 0.09), d('2026-11-15', 9, 'b')]
    const r = dividendYield12m(list, 'a', 10, '2026-12-10')
    expect(r.count).toBe(3) // 2025-12-10 é exatamente 12 meses atrás: fora
    expect(r.perShare).toBeCloseTo(0.27, 6)
    expect(r.pct).toBeCloseTo(2.7, 6)
  })
  it('ignora rendimento com data futura (anunciado) e sem cotação não calcula %', () => {
    const list = [d('2026-12-20', 0.1)]
    expect(dividendYield12m(list, 'a', 10, '2026-12-10').count).toBe(0)
    expect(dividendYield12m([d('2026-11-01', 0.1)], 'a', null, '2026-12-10').pct).toBeNull()
  })
  it('29/02 vira 28/02 no ano anterior', () => {
    expect(twelveMonthsBefore('2028-02-29')).toBe('2027-02-28')
    expect(twelveMonthsBefore('2026-12-10')).toBe('2025-12-10')
  })
})

describe('simulador de aporte', () => {
  const base = { heldQty: 100, heldCost: 1000, portfolioMarket: 2000, perShare12m: 1.2 }
  it('compra só unidades inteiras e mostra a sobra', () => {
    const r = simulateContribution({ ...base, budget: 250, price: 12 })!
    expect(r.units).toBe(20)
    expect(r.cost).toBe(240)
    expect(r.leftover).toBe(10)
    expect(r.newQty).toBe(120)
    expect(r.newAvg).toBeCloseTo(1240 / 120, 6)
    expect(r.newValue).toBe(1440)
  })
  it('concentração usa o novo total da carteira', () => {
    const r = simulateContribution({ ...base, budget: 120, price: 12 })!
    // ativo vale 1200 (100×12), resto 800; depois 110×12=1320 → 1320/2120
    expect(r.concentration).toBeCloseTo((1320 / 2120) * 100, 6)
  })
  it('renda mensal estimada = unidades × proventos/ano ÷ 12', () => {
    expect(simulateContribution({ ...base, budget: 120, price: 12 })!.monthlyIncome).toBe(1)
    expect(simulateContribution({ ...base, perShare12m: 0, budget: 120, price: 12 })!.monthlyIncome).toBeNull()
  })
  it('verba menor que o preço compra 0; entradas inválidas dão null', () => {
    expect(simulateContribution({ ...base, budget: 5, price: 12 })!.units).toBe(0)
    expect(simulateContribution({ ...base, budget: 0, price: 12 })).toBeNull()
    expect(simulateContribution({ ...base, budget: 100, price: 0 })).toBeNull()
  })
})
