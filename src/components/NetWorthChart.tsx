import { formatBRL } from '../lib/money'
import { dayMonth } from '../lib/period'
import { change, type NetPoint } from '../lib/networth'

export function NetWorthChart({ points }: { points: NetPoint[] }) {
  if (points.length < 2) {
    return <div className="mut">O gráfico aparece a partir do segundo dia: o app guarda uma foto do seu patrimônio a cada dia em que você abre o Painel.</div>
  }
  const W = 600, H = 160, P = 8
  const vals = points.map((p) => p.value)
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1
  const x = (i: number) => P + (i * (W - 2 * P)) / (points.length - 1)
  const y = (v: number) => H - P - ((v - lo) * (H - 2 * P)) / span
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const c = change(points)!
  const first = points[0], end = points[points.length - 1]
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" style={{ display: 'block' }}
        aria-label={`Patrimônio de ${dayMonth(first.date)} a ${dayMonth(end.date)}: de ${formatBRL(first.value)} para ${formatBRL(end.value)}`}>
        <path d={d} fill="none" stroke="var(--c1)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(points.length - 1)} cy={y(end.value)} r="4.5" fill="var(--c1)" />
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }} className="mut">
        <span>{dayMonth(first.date)} · {formatBRL(first.value)}</span>
        <span>{dayMonth(end.date)} · {formatBRL(end.value)}</span>
      </div>
      <div style={{ marginTop: 6, color: c.diff >= 0 ? 'var(--up)' : 'var(--down)' }}>
        {c.diff >= 0 ? 'Subiu' : 'Caiu'} {formatBRL(Math.abs(c.diff))}{c.pct !== null ? ` (${Math.abs(c.pct).toFixed(1).replace('.', ',')}%)` : ''} no período
      </div>
    </div>
  )
}
