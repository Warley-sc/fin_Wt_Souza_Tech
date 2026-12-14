import { formatBRL } from '../lib/money'
import { monthShort } from '../lib/period'
import type { CreditDebitMonth } from '../lib/cards'

export function CreditDebitChart({ data }: { data: CreditDebitMonth[] }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.credit, d.debit, d.cash]))
  const totalC = data.reduce((s, d) => s + d.credit, 0)
  const totalD = data.reduce((s, d) => s + d.debit, 0)
  const totalM = data.reduce((s, d) => s + d.cash, 0)
  if (totalC === 0 && totalD === 0 && totalM === 0) return <div className="mut">Ainda não há gastos no crédito, no débito nem em dinheiro nestes meses.</div>
  const W = 600, H = 170, base = H - 22, top = 8
  const slot = W / data.length
  const h = (v: number) => (v / max) * (base - top)
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" style={{ display: 'block' }}
        aria-label={`Gastos por mês no crédito (${formatBRL(totalC)}), no débito (${formatBRL(totalD)}) e em dinheiro (${formatBRL(totalM)})`}>
        <line x1="0" x2={W} y1={base} y2={base} style={{ stroke: 'var(--line)' }} />
        {data.map((d, i) => {
          const x = i * slot + slot / 2
          const w = Math.min(24, slot / 4)
          return (
            <g key={d.month}>
              <rect x={x - w * 1.5 - 3} y={base - h(d.credit)} width={w} height={h(d.credit)} rx="4" style={{ fill: 'var(--c1)' }} />
              <rect x={x - w / 2} y={base - h(d.debit)} width={w} height={h(d.debit)} rx="4" style={{ fill: 'var(--c4)' }} />
              <rect x={x + w / 2 + 3} y={base - h(d.cash)} width={w} height={h(d.cash)} rx="4" style={{ fill: 'var(--up)' }} />
              <text x={x} y={H - 6} textAnchor="middle" fontSize="12" style={{ fill: 'var(--mut)' }}>{monthShort(d.month)}</text>
            </g>
          )
        })}
      </svg>
      <div className="chips" style={{ marginTop: 8 }}>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--c1)', marginRight: 6 }} />Crédito: <strong>{formatBRL(totalC)}</strong></span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--c4)', marginRight: 6 }} />Débito: <strong>{formatBRL(totalD)}</strong></span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--up)', marginRight: 6 }} />Dinheiro: <strong>{formatBRL(totalM)}</strong></span>
      </div>
    </div>
  )
}
