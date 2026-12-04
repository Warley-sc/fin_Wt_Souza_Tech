// Navegação do Histórico: semana, mês, ano e calendário. Datas são texto "AAAA-MM-DD".
import { addMonths, monthEnd, monthLong, monthOf, monthYear, dayMonth } from './period'
import { sumBRL } from './money'

export type View = 'semana' | 'mes' | 'ano' | 'calendario'
const pad = (n: number) => String(n).padStart(2, '0')
const utc = (ymd: string) => new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))))
const fmt = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

export const addDays = (ymd: string, n: number) => fmt(new Date(utc(ymd).getTime() + n * 86400000))
export const weekStart = (ymd: string) => addDays(ymd, -utc(ymd).getUTCDay()) // domingo

export function rangeFor(view: View, anchor: string): { from: string; to: string; label: string } {
  if (view === 'semana') {
    const from = weekStart(anchor)
    const to = addDays(from, 6)
    return { from, to, label: `${dayMonth(from)} a ${dayMonth(to)}/${to.slice(0, 4)}` }
  }
  if (view === 'ano') return { from: `${anchor.slice(0, 4)}-01-01`, to: `${anchor.slice(0, 4)}-12-31`, label: anchor.slice(0, 4) }
  const m = monthOf(anchor)
  return { from: m, to: monthEnd(m), label: monthYear(m) }
}

export function shift(view: View, anchor: string, dir: 1 | -1): string {
  if (view === 'semana') return addDays(anchor, 7 * dir)
  if (view === 'ano') return addMonths(anchor, 12 * dir)
  return addMonths(monthOf(anchor), dir)
}

// Células do calendário (domingo primeiro); null = espaço vazio.
export function calendarCells(anchor: string): Array<string | null> {
  const m = monthOf(anchor)
  const lead = utc(m).getUTCDay()
  const days = Number(monthEnd(m).slice(8, 10))
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${m.slice(0, 8)}${pad(i + 1)}`)]
}

type Row = { kind: string; amount: number; occurred_on: string }

// Receitas, despesas e resultado. Transferências nunca entram.
export function sums(rows: Row[]) {
  const income = sumBRL(rows.filter((r) => r.kind === 'receita').map((r) => r.amount))
  const expense = sumBRL(rows.filter((r) => r.kind === 'despesa').map((r) => r.amount))
  return { income, expense, result: sumBRL([income, -expense]) }
}

export function byDay<T extends Row>(rows: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const r of rows) m.set(r.occurred_on, [...(m.get(r.occurred_on) ?? []), r])
  return m
}

export const dayTitle = (ymd: string) => {
  const names = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
  return `${names[utc(ymd).getUTCDay()]}, ${dayMonth(ymd)}`
}
export { monthLong }
