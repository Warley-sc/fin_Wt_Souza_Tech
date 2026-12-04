import { describe, expect, it } from 'vitest'
import { addMonths, buildPeriod, lastMonths, monthEnd, todayBR } from './period'

describe('datas', () => {
  it('hoje no fuso de São Paulo, mesmo perto da meia-noite UTC', () => {
    expect(todayBR(new Date('2026-12-01T02:30:00Z'))).toBe('2026-11-30')
    expect(todayBR(new Date('2026-12-01T12:00:00Z'))).toBe('2026-12-01')
  })
  it('soma meses atravessando o ano', () => {
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01')
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01')
  })
  it('acha o último dia do mês, inclusive em ano bissexto', () => {
    expect(monthEnd('2026-02-01')).toBe('2026-02-28')
    expect(monthEnd('2028-02-01')).toBe('2028-02-29')
    expect(monthEnd('2026-12-01')).toBe('2026-12-31')
  })
})

describe('períodos', () => {
  it('mês atual e mês anterior', () => {
    const m0 = buildPeriod('m0', '2026-12-01')
    expect([m0.from, m0.to, m0.label]).toEqual(['2026-12-01', '2026-12-31', 'Dezembro 2026'])
    const m1 = buildPeriod('m1', '2026-01-15')
    expect([m1.from, m1.to]).toEqual(['2025-12-01', '2025-12-31'])
  })
  it('últimos 3 e 6 meses incluem o mês atual', () => {
    expect(buildPeriod('l3', '2026-12-01').months).toEqual(['2026-10-01', '2026-11-01', '2026-12-01'])
    expect(buildPeriod('l6', '2026-12-01').months).toHaveLength(6)
  })
  it('personalizado aceita meses na ordem trocada', () => {
    const p = buildPeriod('custom', '2026-12-01', { from: '2026-10-01', to: '2026-08-01' })
    expect([p.from, p.to, p.months.length]).toEqual(['2026-08-01', '2026-10-31', 3])
  })
  it('lastMonths devolve do mais antigo ao mais novo', () => {
    expect(lastMonths('2026-12-01', 6)).toEqual(['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'])
  })
})
