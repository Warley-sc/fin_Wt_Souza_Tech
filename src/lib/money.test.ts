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

import { centsToNumeric, parseBRL, toInputText } from './money'

describe('parseBRL', () => {
  it('lê valores digitados no padrão brasileiro', () => {
    expect(parseBRL('150')).toBe(15000)
    expect(parseBRL('150,5')).toBe(15050)
    expect(parseBRL('1.500,00')).toBe(150000)
    expect(parseBRL(' 0,01 ')).toBe(1)
  })
  it('recusa o que não é valor', () => {
    for (const bad of ['', 'abc', '1,234', '1.5', '-5', '1..000,00', '12,345']) expect(parseBRL(bad)).toBeNull()
  })
  it('converte para o banco e de volta', () => {
    expect(centsToNumeric(28640)).toBe('286.40')
    expect(toInputText('286.4')).toBe('286,40')
  })
})
