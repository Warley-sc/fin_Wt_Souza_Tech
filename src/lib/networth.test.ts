import { describe, expect, it } from 'vitest'
import { change, netWorthSeries, type Snapshot } from './networth'

const s = (environment: 'PF' | 'PJ', snap_on: string, cash: number, invested = 0, debt = 0): Snapshot => ({ environment, snap_on, cash, invested, debt })

describe('evolução do patrimônio', () => {
  it('um ambiente: contas + investimentos − dívidas, em ordem de data', () => {
    const r = netWorthSeries([s('PF', '2026-12-02', 1000, 500, 200), s('PF', '2026-12-01', 900)], 'PF')
    expect(r).toEqual([{ date: '2026-12-01', value: 900 }, { date: '2026-12-02', value: 1300 }])
  })
  it('consolidado soma PF e PJ e mantém a última foto de quem não tem foto no dia', () => {
    const r = netWorthSeries([s('PF', '2026-12-01', 1000), s('PJ', '2026-12-01', 500), s('PF', '2026-12-02', 1100)], null)
    expect(r.map((p) => p.value)).toEqual([1500, 1600])
  })
  it('variação: diferença e %, e null com menos de 2 pontos', () => {
    const c = change([{ date: 'a', value: 1000 }, { date: 'b', value: 1100 }])!
    expect(c.diff).toBe(100)
    expect(c.pct).toBeCloseTo(10, 6)
    expect(change([{ date: 'a', value: 1 }])).toBeNull()
  })
  it('centavos não acumulam erro', () => {
    expect(netWorthSeries([s('PF', '2026-12-01', 0.1, 0.2)], 'PF')[0].value).toBe(0.3)
  })
})
