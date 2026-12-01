import { describe, expect, it } from 'vitest'
import { formatBRL, sumBRL } from './money'

describe('formatBRL', () => {
  it('formata no padrão brasileiro', () => {
    expect(formatBRL(0)).toBe('R$ 0,00')
    expect(formatBRL(1234.5)).toBe('R$ 1.234,50')
    expect(formatBRL('1500')).toBe('R$ 1.500,00')
    expect(formatBRL(1234567.89)).toBe('R$ 1.234.567,89')
  })
  it('mostra negativos com sinal de menos', () => {
    expect(formatBRL(-286.4)).toBe('− R$ 286,40')
  })
})

describe('sumBRL', () => {
  it('soma sem erro de ponto flutuante', () => {
    expect(sumBRL([0.1, 0.2])).toBe(0.3)
    expect(sumBRL(['33.34', '33.33', '33.33'])).toBe(100)
    expect(sumBRL([])).toBe(0)
  })
})
