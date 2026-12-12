// Bens: situação da garantia e totais. Valor de revenda é estimativa do próprio usuário.
import { sumBRL } from './money'

export type Condition = 'novo' | 'bom' | 'regular' | 'ruim'
export const CONDITION_LABEL: Record<Condition, string> = { novo: 'Novo', bom: 'Bom', regular: 'Regular', ruim: 'Ruim' }

export type Asset = {
  id: string
  environment: 'PF' | 'PJ'
  name: string
  category: string | null
  serial_number: string | null
  purchase_on: string
  purchase_price: number
  warranty_until: string | null
  condition: Condition
  resale_estimate: number | null
  notes: string | null
  status: 'ativo' | 'vendido'
  sold_on: string | null
  sold_price: number | null
  transaction_id: string | null
}

const dayNumber = (ymd: string) => Math.floor(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000)

export type Warranty = { state: 'none' | 'ok' | 'soon' | 'expired'; days: number | null }
// "soon" = vence em até 60 dias. O dia do vencimento ainda conta como dentro da garantia.
export function warranty(until: string | null, today: string): Warranty {
  if (!until) return { state: 'none', days: null }
  const days = dayNumber(until) - dayNumber(today)
  return { state: days < 0 ? 'expired' : days <= 60 ? 'soon' : 'ok', days }
}

export function warrantyText(w: Warranty): string {
  if (w.state === 'none' || w.days === null) return 'Sem garantia informada'
  if (w.state === 'expired') return `Garantia vencida há ${-w.days} ${-w.days === 1 ? 'dia' : 'dias'}`
  if (w.days === 0) return 'Garantia vence hoje'
  return `Garantia por mais ${w.days} ${w.days === 1 ? 'dia' : 'dias'}`
}

export function assetTotals(list: Asset[]) {
  const active = list.filter((a) => a.status === 'ativo')
  return {
    count: active.length,
    paid: sumBRL(active.map((a) => a.purchase_price)),
    resale: sumBRL(active.map((a) => a.resale_estimate ?? 0)),
    withoutResale: active.filter((a) => a.resale_estimate === null).length,
  }
}
