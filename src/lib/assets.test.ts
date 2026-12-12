import { describe, expect, it } from 'vitest'
import { assetTotals, warranty, warrantyText, type Asset } from './assets'

const a = (o: Partial<Asset>): Asset => ({
  id: 'x', environment: 'PF', name: 'N', category: null, serial_number: null, purchase_on: '2026-01-01', purchase_price: 100, warranty_until: null,
  condition: 'bom', resale_estimate: null, notes: null, status: 'ativo', sold_on: null, sold_price: null, transaction_id: null, ...o,
})

describe('garantia', () => {
  it('sem data, dentro, perto de vencer, vence hoje e vencida', () => {
    expect(warranty(null, '2026-12-11').state).toBe('none')
    expect(warranty('2027-12-11', '2026-12-11').state).toBe('ok')
    expect(warranty('2027-02-09', '2026-12-11')).toEqual({ state: 'soon', days: 60 })
    expect(warranty('2027-02-10', '2026-12-11').state).toBe('ok')
    expect(warranty('2026-12-11', '2026-12-11')).toEqual({ state: 'soon', days: 0 })
    expect(warranty('2026-12-10', '2026-12-11')).toEqual({ state: 'expired', days: -1 })
  })
  it('conta dias na virada de ano e em ano bissexto', () => {
    expect(warranty('2028-03-01', '2028-02-28').days).toBe(2)
    expect(warranty('2027-01-02', '2026-12-30').days).toBe(3)
  })
  it('textos em português', () => {
    expect(warrantyText(warranty('2026-12-10', '2026-12-11'))).toBe('Garantia vencida há 1 dia')
    expect(warrantyText(warranty('2026-12-11', '2026-12-11'))).toBe('Garantia vence hoje')
    expect(warrantyText(warranty('2026-12-12', '2026-12-11'))).toBe('Garantia por mais 1 dia')
    expect(warrantyText(warranty(null, '2026-12-11'))).toBe('Sem garantia informada')
  })
})

describe('totais dos bens', () => {
  it('soma só os ativos e avisa quantos estão sem estimativa de revenda', () => {
    const r = assetTotals([a({ purchase_price: 3000.1, resale_estimate: 1500.2 }), a({ purchase_price: 0.2 }), a({ status: 'vendido', purchase_price: 999, resale_estimate: 999 })])
    expect(r).toEqual({ count: 2, paid: 3000.3, resale: 1500.2, withoutResale: 1 })
  })
})
