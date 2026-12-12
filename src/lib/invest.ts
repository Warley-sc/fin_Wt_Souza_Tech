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

// ---- Rendimentos (proventos) ----
export type Distribution = {
  id: string
  security_id: string
  security_name: string
  ticker: string | null
  pay_date: string // YYYY-MM-DD
  per_share: number
  quantity: number
  total: number
  status: 'pago' | 'pendente'
  transaction_id: string
}

// Mesma data, 12 meses antes (29/02 vira 28/02).
export function twelveMonthsBefore(today: string): string {
  const [y, m, d] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate()
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

// Dividend yield dos últimos 12 meses: soma do valor por cota pago de (hoje − 12 meses, hoje] ÷ cotação atual.
// É estimativa: o passado não garante o futuro e a cotação é a que você informou.
export function dividendYield12m(list: Distribution[], securityId: string, lastPrice: number | null, today: string) {
  const from = twelveMonthsBefore(today)
  const mine = list.filter((d) => d.security_id === securityId && d.pay_date > from && d.pay_date <= today)
  const perShare = mine.reduce((s, d) => s + Math.round(d.per_share * 1e6), 0) / 1e6
  const count = mine.length
  if (!lastPrice || lastPrice <= 0 || count === 0) return { perShare, count, pct: null as number | null }
  return { perShare, count, pct: (perShare / lastPrice) * 100 }
}

// ---- Simulador de aporte (só conta; não recomenda comprar nada) ----
export type SimInput = {
  budget: number // verba em reais
  price: number // preço por unidade
  heldQty: number
  heldCost: number // custo total atual da posição
  portfolioMarket: number // valor estimado de todos os investimentos do ambiente
  perShare12m: number // proventos por cota nos últimos 12 meses (0 se não souber)
}
export function simulateContribution(i: SimInput) {
  if (!(i.budget > 0) || !(i.price > 0)) return null
  const units = Math.floor(Math.round((i.budget / i.price) * 1e8) / 1e8)
  const cost = Math.round(units * i.price * 100) / 100
  const leftover = Math.round((i.budget - cost) * 100) / 100
  const newQty = i.heldQty + units
  const newCost = Math.round((i.heldCost + cost) * 100) / 100
  const newAvg = newQty > 0 ? newCost / newQty : 0
  const newValue = Math.round(newQty * i.price * 100) / 100
  const oldValue = Math.round(i.heldQty * i.price * 100) / 100
  // O valor do ativo é reavaliado ao preço informado; o restante da carteira fica como está.
  const rest = Math.max(0, i.portfolioMarket - oldValue)
  const newTotal = rest + newValue
  return {
    units, cost, leftover, newQty, newAvg, newValue,
    concentration: newTotal > 0 ? (newValue / newTotal) * 100 : null as number | null,
    monthlyIncome: i.perShare12m > 0 ? Math.round(((units * i.perShare12m) / 12) * 100) / 100 : null as number | null,
  }
}
