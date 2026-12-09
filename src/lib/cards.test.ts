import { describe, expect, it } from 'vitest'
import { addMonthsKeepDay, cardDueDate, groupStatements, splitInstallments, type Instalment } from './cards'

describe('cards', () => {
  it('vencimento: mesmos casos do banco', () => {
    expect(cardDueDate(10, 20, '2026-12-05')).toBe('2026-12-20')
    expect(cardDueDate(10, 20, '2026-12-10')).toBe('2026-12-20')
    expect(cardDueDate(10, 20, '2026-12-11')).toBe('2027-01-20')
    expect(cardDueDate(25, 5, '2026-12-10')).toBe('2027-01-05')
    expect(cardDueDate(25, 5, '2026-12-26')).toBe('2027-02-05')
    expect(cardDueDate(10, 31, '2027-02-05')).toBe('2027-02-28')
    expect(cardDueDate(31, 10, '2027-02-28')).toBe('2027-03-10')
  })
  it('soma meses mantendo o dia', () => {
    expect(addMonthsKeepDay('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonthsKeepDay('2027-01-31', 2)).toBe('2027-03-31')
    expect(addMonthsKeepDay('2026-12-20', 2)).toBe('2027-02-20')
  })
  it('R$ 100 em 3 vira 33,34 + 33,33 + 33,33', () => {
    expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333])
    expect(splitInstallments(10000, 3).reduce((a, b) => a + b)).toBe(10000)
    expect(splitInstallments(100, 1)).toEqual([100])
    expect(splitInstallments(1, 3)).toEqual([1, 0, 0])
  })
  it('agrupa em faturas por cartão e vencimento, sem erro de centavos', () => {
    const mk = (id: string, due: string, amount: number, paid = false): Instalment => ({
      id, environment: 'PF', transaction_id: id, description: id, purchase_on: '2026-12-01', account_id: 'c1', account_name: 'Nubank', account_kind: 'cartao',
      number: 1, total_count: 1, due_on: due, amount, payment_transaction_id: paid ? 'p' : null, paid_on: paid ? '2026-12-20' : null, principal: amount,
    })
    const s = groupStatements([mk('a', '2027-01-20', 0.1), mk('b', '2027-01-20', 0.2), mk('c', '2026-12-20', 50), mk('d', '2026-12-20', 10, true)])
    expect(s.map((x) => [x.due_on, x.total, x.paid])).toEqual([['2026-12-20', 50, false], ['2026-12-20', 10, true], ['2027-01-20', 0.3, false]])
  })
})
