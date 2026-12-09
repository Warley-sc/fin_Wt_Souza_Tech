// Investimentos manuais. O banco calcula preço médio e posição; aqui só formatação, leitura de números e agregados.
import { sumBRL } from './money'

export type SecurityKind = 'acao' | 'fii' | 'etf' | 'renda_fixa' | 'tesouro' | 'cripto' | 'outro'
export const KIND_LABEL: Record<SecurityKind, string> = {
  acao: 'Ação', fii: 'FII', etf: 'ETF', renda_fixa: 'Renda fixa (CDB, LCI…)', tesouro: 'Tesouro Direto', cripto: 'Cripto', outro: 'Outro',
}
export const KIND_SHORT: Record<SecurityKind, string> = { acao: 'Ações', fii: 'FIIs', etf: 'ETFs', renda_fixa: 'Renda fixa', tesouro: 'Tesouro', cripto: 'Cripto', outro: 'Outros' }
export const FIXED_KINDS: SecurityKind[] = ['renda_fixa', 'tesouro']

export type Position = {
  id: string
  environment: 'PF' | 'PJ'
  name: string
  ticker: string | null
  kind: SecurityKind
  account_id: string
  account_name: string
  active: boolean
  quantity: number
  avg_price: number
  cost: number
  last_price: number | null
  quoted_on: string | null
  has_quote: boolean
  market_value: number
}

// Lê "1.234,56", "10,5" ou "10.5" e devolve texto numérico ("1234.56"), ou null se inválido.
export function parseDecimal(text: string, maxDecimals = 8): string | null {
  let t = text.trim().replace(/\s/g, '')
  if (!t) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, '')
  if (!/^\d+(\.\d+)?$/.test(t)) return null
  const [int, dec = ''] = t.split('.')
  if (dec.length > maxDecimals) return null
  const out = dec ? `${int.replace(/^0+(?=\d)/, '')}.${dec}` : int.replace(/^0+(?=\d)/, '')
  return Number(out) > 0 ? out : null
}

export const fmtQty = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 8 })
export const fmtPrice = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 6 })

export function totals(list: Position[]) {
  const held = list.filter((p) => p.quantity > 0)
  const market = sumBRL(held.map((p) => p.market_value))
  const cost = sumBRL(held.map((p) => p.cost))
  const result = sumBRL([market, -cost])
  return { market, cost, result, pct: cost > 0 ? (result / cost) * 100 : null }
}

// Quanto cada classe pesa no total (para o gráfico de distribuição).
export function allocation(list: Position[]): Array<{ kind: SecurityKind; value: number; pct: number }> {
  const held = list.filter((p) => p.quantity > 0 && p.market_value > 0)
  const total = sumBRL(held.map((p) => p.market_value))
  const by = new Map<SecurityKind, number>()
  for (const p of held) by.set(p.kind, sumBRL([by.get(p.kind) ?? 0, p.market_value]))
  return [...by.entries()].map(([kind, value]) => ({ kind, value, pct: total > 0 ? (value / total) * 100 : 0 })).sort((a, b) => b.value - a.value)
}
