import { describe, expect, it } from 'vitest'
import { goalStatus, monthsLeft, type Goal } from './goals'

const g = (o: Partial<Goal> = {}): Goal => ({ id: '1', environment: 'PF', name: 'Viagem', target_amount: 1200, target_on: null, account_id: null, manual_amount: 0, active: true, ...o })

describe('meses até a data', () => {
  it('conta o mês atual e o do vencimento; nunca menos de 1', () => {
    expect(monthsLeft('2026-12-11', '2027-03-11')).toBe(4)
    expect(monthsLeft('2026-12-11', '2027-03-10')).toBe(3)
    expect(monthsLeft('2026-12-11', '2026-12-31')).toBe(1)
    expect(monthsLeft('2026-12-11', '2026-12-11')).toBe(1)
  })
})

describe('situação da meta', () => {
  const today = '2026-12-11'
  it('valor manual: quanto falta, % e quanto guardar por mês (arredonda para cima)', () => {
    const s = goalStatus(g({ manual_amount: 200, target_on: '2027-03-11' }), null, today)
    expect(s).toMatchObject({ saved: 200, remaining: 1000, months: 4, monthly: 250, done: false, late: false })
    expect(s.pct).toBeCloseTo(16.6667, 3)
    expect(goalStatus(g({ target_on: '2027-03-11', target_amount: 1000 }), null, today).monthly).toBe(250)
    expect(goalStatus(g({ target_on: '2027-02-11', target_amount: 100 }), null, today).monthly).toBe(33.34)
  })
  it('com conta ligada usa o saldo da conta e ignora o valor manual', () => {
    const s = goalStatus(g({ account_id: 'a', manual_amount: 5 }), 900, today)
    expect(s.saved).toBe(900); expect(s.remaining).toBe(300)
  })
  it('meta batida: restante zero, 100% e sem valor mensal', () => {
    const s = goalStatus(g({ manual_amount: 1500, target_on: '2027-03-11' }), null, today)
    expect(s).toMatchObject({ remaining: 0, pct: 100, done: true, monthly: null })
  })
  it('data passada e meta não batida: atrasada, sem valor mensal; sem data: sem valor mensal', () => {
    expect(goalStatus(g({ target_on: '2026-11-30' }), null, today)).toMatchObject({ late: true, monthly: null })
    expect(goalStatus(g(), null, today)).toMatchObject({ late: false, monthly: null, months: null })
  })
})
