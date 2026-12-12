// Evolução do patrimônio a partir das fotos diárias. Patrimônio = contas + investimentos − dívidas.
import { sumBRL } from './money'

export type Snapshot = { environment: 'PF' | 'PJ'; snap_on: string; cash: number; invested: number; debt: number }
export type NetPoint = { date: string; value: number }

// Junta os ambientes por dia (consolidado) ou filtra um. Em cada dia só entra quem já tinha foto até ali
// (a última foto conhecida de cada ambiente vale até a próxima).
export function netWorthSeries(list: Snapshot[], env: 'PF' | 'PJ' | null): NetPoint[] {
  const rows = list.filter((s) => !env || s.environment === env).sort((a, b) => a.snap_on.localeCompare(b.snap_on))
  const dates = [...new Set(rows.map((r) => r.snap_on))]
  const last = new Map<string, number>()
  return dates.map((date) => {
    for (const r of rows.filter((x) => x.snap_on === date)) last.set(r.environment, sumBRL([r.cash, r.invested, -r.debt]))
    return { date, value: sumBRL([...last.values()]) }
  })
}

export function change(points: NetPoint[]) {
  if (points.length < 2) return null
  const first = points[0], end = points[points.length - 1]
  const diff = sumBRL([end.value, -first.value])
  return { diff, from: first.date, to: end.date, pct: first.value > 0 ? (diff / first.value) * 100 : null }
}
