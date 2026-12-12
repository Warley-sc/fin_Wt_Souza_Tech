import { describe, expect, it } from 'vitest'
import { nextDate, occurrenceDate } from './recurrence'

describe('datas da recorrência (mesma regra do banco)', () => {
  it('mensal no dia 31 e anual em 29/02', () => {
    expect([0, 1, 2, 3].map((n) => occurrenceDate('2026-01-31', 'mensal', n))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
    expect(occurrenceDate('2028-02-29', 'anual', 1)).toBe('2029-02-28')
  })
  it('semanal soma 7 dias, inclusive na virada do ano', () => {
    expect(occurrenceDate('2026-12-11', 'semanal', 2)).toBe('2026-12-25')
    expect(occurrenceDate('2026-12-28', 'semanal', 1)).toBe('2027-01-04')
  })
  it('próxima data respeita o fim da série', () => {
    expect(nextDate('2026-12-11', 'mensal', 1, null)).toBe('2027-01-11')
    expect(nextDate('2026-12-11', 'mensal', 1, '2027-01-10')).toBeNull()
    expect(nextDate('2026-12-11', 'mensal', 1, '2027-01-11')).toBe('2027-01-11')
  })
})
