// Calendário de vencimentos e projeção de caixa. Tudo aqui é PREVISTO: vem de lançamentos pendentes e parcelas em aberto.
// O saldo de partida é o confirmado (só o que já foi pago ou recebido).
import { addMonths, monthEnd, monthOf } from './period'

export type DueItem = {
  id: string
  date: string // YYYY-MM-DD de vencimento
  kind: 'receita' | 'despesa'
  amount: number
  label: string
  source: 'lancamento' | 'parcela'
}

export const savingsRate = (income: number, expense: number): number | null => (income > 0 ? ((income - expense) / income) * 100 : null)

// Semanas do mês começando no domingo; dias fora do mês ficam null.
export function calendarGrid(month01: string): Array<Array<string | null>> {
  const y = +month01.slice(0, 4), m = +month01.slice(5, 7)
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const days = +monthEnd(month01).slice(8, 10)
  const cells: Array<string | null> = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month01.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)]
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
}

export function byDate(items: DueItem[]): Map<string, DueItem[]> {
  const map = new Map<string, DueItem[]>()
  for (const it of items) map.set(it.date, [...(map.get(it.date) ?? []), it])
  return map
}

const c = (n: number) => Math.round(n * 100)

export type ProjectionMonth = { month: string; income: number; expense: number; net: number; end: number }
export type Projection = { overdueIn: number; overdueOut: number; months: ProjectionMonth[] }

// Saldo confirmado hoje + o que está previsto para cada mês. Atrasados (vencidos e ainda pendentes) entram no primeiro mês.
export function projectCash(start: number, items: DueItem[], today: string, horizon: number): Projection {
  const first = monthOf(today)
  const last = monthEnd(addMonths(first, horizon - 1))
  let overdueIn = 0, overdueOut = 0
  const per = new Map<string, { i: number; o: number }>()
  for (let k = 0; k < horizon; k++) per.set(addMonths(first, k), { i: 0, o: 0 })
  for (const it of items) {
    if (it.date < today) {
      if (it.kind === 'receita') overdueIn += c(it.amount); else overdueOut += c(it.amount)
      continue
    }
    if (it.date > last) continue
    const slot = per.get(monthOf(it.date))
    if (!slot) continue
    if (it.kind === 'receita') slot.i += c(it.amount); else slot.o += c(it.amount)
  }
  let run = c(start)
  const months = [...per.entries()].map(([month, v], idx) => {
    const income = v.i + (idx === 0 ? overdueIn : 0)
    const expense = v.o + (idx === 0 ? overdueOut : 0)
    run += income - expense
    return { month, income: income / 100, expense: expense / 100, net: (income - expense) / 100, end: run / 100 }
  })
  return { overdueIn: overdueIn / 100, overdueOut: overdueOut / 100, months }
}
