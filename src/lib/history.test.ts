import { describe, expect, it } from 'vitest'
import { addDays, byDay, calendarCells, rangeFor, shift, sums, weekStart } from './history'

describe('history', () => {
  it('semana vai de domingo a sábado', () => {
    expect(weekStart('2026-12-04')).toBe('2026-11-29') // sexta -> domingo anterior
    expect(rangeFor('semana', '2026-12-04')).toMatchObject({ from: '2026-11-29', to: '2026-12-05', label: '29/11 a 05/12/2026' })
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('mês e ano', () => {
    expect(rangeFor('mes', '2026-02-10')).toMatchObject({ from: '2026-02-01', to: '2026-02-28', label: 'Fevereiro 2026' })
    expect(rangeFor('ano', '2026-05-05')).toMatchObject({ from: '2026-01-01', to: '2026-12-31', label: '2026' })
  })
  it('navegação respeita fim de mês e virada de ano', () => {
    expect(shift('mes', '2026-01-31', -1)).toBe('2025-12-01')
    expect(shift('mes', '2026-12-15', 1)).toBe('2027-01-01')
    expect(shift('ano', '2026-12-01', -1)).toBe('2025-12-01')
    expect(shift('semana', '2026-12-30', 1)).toBe('2027-01-06')
  })
  it('calendário: dezembro de 2026 começa na terça', () => {
    const c = calendarCells('2026-12-10')
    expect(c.slice(0, 3)).toEqual([null, null, '2026-12-01'])
    expect(c.filter(Boolean)).toHaveLength(31)
  })
  it('soma sem transferências e sem erro de centavos', () => {
    const rows = [
      { kind: 'receita', amount: 0.1, occurred_on: '2026-12-01' },
      { kind: 'receita', amount: 0.2, occurred_on: '2026-12-01' },
      { kind: 'despesa', amount: 0.3, occurred_on: '2026-12-02' },
      { kind: 'transferencia', amount: 999, occurred_on: '2026-12-02' },
    ]
    expect(sums(rows)).toEqual({ income: 0.3, expense: 0.3, result: 0 })
    expect(byDay(rows).get('2026-12-02')).toHaveLength(2)
  })
})
