import { describe, expect, it } from 'vitest'
import { budgetState } from './Orcamentos'

describe('budgetState', () => {
  it('ok até 80%, atenção até 100%, estourou acima', () => {
    expect(budgetState(100, 1000)).toMatchObject({ tone: 'ok', pct: 10 })
    expect(budgetState(800, 1000).tone).toBe('warn')
    expect(budgetState(1000, 1000).tone).toBe('warn')
    expect(budgetState(1000.01, 1000).tone).toBe('over')
    expect(budgetState(1200, 1000).text).toContain('200,00')
  })
})
