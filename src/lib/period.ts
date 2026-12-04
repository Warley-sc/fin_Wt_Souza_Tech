// Períodos do painel e dos lançamentos. Datas são texto "AAAA-MM-DD" (sem fuso).
const pad = (n: number) => String(n).padStart(2, '0')

export const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
export const MONTH_LONG = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

// Hoje no fuso de São Paulo.
export function todayBR(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export const monthOf = (ymd: string) => `${ymd.slice(0, 7)}-01`

export function addMonths(month01: string, n: number): string {
  const d = new Date(Date.UTC(Number(month01.slice(0, 4)), Number(month01.slice(5, 7)) - 1 + n, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`
}

export function monthEnd(month01: string): string {
  const d = new Date(Date.UTC(Number(month01.slice(0, 4)), Number(month01.slice(5, 7)), 0))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export function monthsBetween(from01: string, to01: string): string[] {
  const out: string[] = []
  for (let m = from01; m <= to01 && out.length < 120; m = addMonths(m, 1)) out.push(m)
  return out
}

export const monthShort = (month01: string) => MONTH_SHORT[Number(month01.slice(5, 7)) - 1]
export const monthLong = (month01: string) => MONTH_LONG[Number(month01.slice(5, 7)) - 1]
export const monthYear = (month01: string) => `${monthLong(month01)} ${month01.slice(0, 4)}`

export const dayMonth = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
export const fullDate = (ymd: string) => `${dayMonth(ymd)}/${ymd.slice(0, 4)}`

export type PeriodId = 'm0' | 'm1' | 'l3' | 'l6' | 'custom'
export type Period = { id: PeriodId; from: string; to: string; months: string[]; label: string; text: string }
export type CustomRange = { from: string; to: string } // meses, "AAAA-MM-01"

export function buildPeriod(id: PeriodId, today: string, custom?: CustomRange): Period {
  const current = monthOf(today)
  let first = current
  let last = current
  if (id === 'm1') first = last = addMonths(current, -1)
  if (id === 'l3') first = addMonths(current, -2)
  if (id === 'l6') first = addMonths(current, -5)
  if (id === 'custom' && custom) {
    first = custom.from <= custom.to ? custom.from : custom.to
    last = custom.from <= custom.to ? custom.to : custom.from
  }
  const months = monthsBetween(first, last)
  const label =
    id === 'm0' || id === 'm1' ? monthYear(first) : id === 'l3' ? 'Últimos 3 meses' : id === 'l6' ? 'Últimos 6 meses' : 'Personalizado'
  const text = first === last ? `Período: ${monthYear(first)}` : `Período: ${monthShort(first)} ${first.slice(0, 4)} a ${monthShort(last)} ${last.slice(0, 4)}`
  return { id, from: first, to: monthEnd(last), months, label, text }
}

export function periodChoices(today: string): Array<[PeriodId, string]> {
  return [
    ['m0', monthYear(monthOf(today))],
    ['m1', monthYear(addMonths(monthOf(today), -1))],
    ['l3', 'Últimos 3 meses'],
    ['l6', 'Últimos 6 meses'],
    ['custom', 'Personalizado'],
  ]
}

// Os últimos n meses, do mais antigo ao mais novo.
export function lastMonths(today: string, n: number): string[] {
  return monthsBetween(addMonths(monthOf(today), -(n - 1)), monthOf(today))
}
