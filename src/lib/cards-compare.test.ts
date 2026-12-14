import { describe, expect, it } from 'vitest'
import { creditVsDebit } from './cards'

describe('creditVsDebit', () => {
  it('separa crédito e débito por mês e ignora o resto', () => {
    const months = ['2026-11-01', '2026-12-01']
    const r = creditVsDebit(
      [
        { kind: 'despesa', occurred_on: '2026-12-03', amount: 600, account_id: 'k1', payment_method: 'Crédito' },
        { kind: 'despesa', occurred_on: '2026-12-05', amount: 50.1, account_id: 'a1', payment_method: 'Débito' },
        { kind: 'despesa', occurred_on: '2026-12-06', amount: 0.2, account_id: 'a1', payment_method: 'debito' },
        { kind: 'despesa', occurred_on: '2026-11-06', amount: 30, account_id: 'a1', payment_method: 'PIX' },
        { kind: 'despesa', occurred_on: '2026-11-07', amount: 12.5, account_id: 'w1', payment_method: 'Dinheiro' },
        { kind: 'receita', occurred_on: '2026-12-06', amount: 900, account_id: 'a1', payment_method: 'Débito' },
        { kind: 'despesa', occurred_on: '2026-10-06', amount: 10, account_id: 'k1', payment_method: null },
      ],
      new Set(['k1']),
      months,
      new Set(['w1']),
    )
    expect(r).toEqual([{ month: '2026-11-01', credit: 0, debit: 0, cash: 12.5 }, { month: '2026-12-01', credit: 600, debit: 50.3, cash: 0 }])
  })
})
