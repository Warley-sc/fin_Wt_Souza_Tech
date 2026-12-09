import { useState } from 'react'
import { Drop } from './Drop'
import { ASSET_KINDS, useBalances, type Env } from '../data/balances'
import { useCardActions } from '../data/cards'
import { useTxActions } from '../data/transactions'
import type { Statement } from '../lib/cards'
import { formatBRL, sumBRL } from '../lib/money'
import { fullDate, todayBR } from '../lib/period'

const interestOf = (s: Statement) => sumBRL([s.total, -sumBRL(s.items.map((i) => i.principal))])

export function Statements({ list, env, empty, onResult }: { list: Statement[]; env: Env; empty: string; onResult: (ok: string, err: string) => void }) {
  const balances = useBalances()
  const actions = useCardActions()
  const tx = useTxActions()
  const [open, setOpen] = useState<string | null>(null)
  const [paying, setPaying] = useState<string | null>(null)
  const [from, setFrom] = useState('')
  const [on, setOn] = useState(todayBR())
  const accounts = (balances.data ?? []).filter((a) => a.environment === env && ASSET_KINDS.includes(a.kind) && a.kind !== 'investimento')
  const fromId = accounts.find((a) => a.account_id === from)?.account_id ?? accounts[0]?.account_id ?? ''
  const today = todayBR()

  if (list.length === 0) return <div className="row mut">{empty}</div>
  return (
    <>
      {list.map((s) => {
        const overdue = !s.paid && s.due_on < today
        return (
          <div className="row" key={s.key} style={{ flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 180px' }}>
              {s.paid ? 'Paga' : overdue ? 'Vencida' : 'Aberta'} · vence {fullDate(s.due_on)}
              <div className="mut" style={{ fontSize: 12 }}>
                {s.items.length} parcela{s.items.length > 1 ? 's' : ''}{s.paid && s.items[0].paid_on ? ` · paga em ${fullDate(s.items[0].paid_on)}` : ''}
              </div>
            </div>
            <strong style={{ color: overdue ? 'var(--down)' : undefined }}>{formatBRL(s.total)}</strong>
            <button className="btn" aria-expanded={open === s.key} aria-label={`Ver itens da fatura de ${fullDate(s.due_on)}`} onClick={() => setOpen(open === s.key ? null : s.key)}>⋯</button>
            {open === s.key && (
              <div style={{ flexBasis: '100%' }}>
                {s.items.map((i) => (
                  <div key={i.id} style={{ display: 'flex', gap: 10, fontSize: 13 }}>
                    <span style={{ flex: 1, minWidth: 0 }}>{i.description} · {i.number}/{i.total_count}</span>
                    <span>{formatBRL(i.amount)}</span>
                  </div>
                ))}
                <div className="chips" style={{ marginTop: 10 }}>
                  {!s.paid && <button className="btn on primary" onClick={() => { setPaying(paying === s.key ? null : s.key); setFrom(fromId); setOn(today) }}>Pagar</button>}
                  {s.paid && s.items[0].payment_transaction_id && (
                    <button className="btn" disabled={tx.remove.isPending}
                      onClick={async () => {
                        try { await tx.remove.mutateAsync(s.items[0].payment_transaction_id!); onResult('Pagamento desfeito: as parcelas voltaram para em aberto.', '') } catch (e) { onResult('', (e as Error).message) }
                      }}>Desfazer pagamento</button>
                  )}
                </div>
              </div>
            )}
            {paying === s.key && (
              <div style={{ flexBasis: '100%' }} className="card form">
                <div className="two">
                  <Drop label="Pagar com" value={fromId} options={accounts.map((a): [string, string] => [a.account_id, a.name])} onPick={setFrom} />
                  <label>
                    Data do pagamento
                    <input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
                  </label>
                </div>
                <div className="mut" style={{ margin: '8px 0' }}>
                  {interestOf(s) > 0
                    ? `Tira ${formatBRL(s.total)} da conta: ${formatBRL(sumBRL(s.items.map((i) => i.principal)))} abatem a dívida e ${formatBRL(interestOf(s))} de juros viram despesa.`
                    : `Reduz a dívida e tira ${formatBRL(s.total)} da conta. Não é uma nova despesa.`}
                </div>
                <div className="chips">
                  <button className="btn on primary" disabled={actions.pay.isPending || !fromId || !on}
                    onClick={async () => {
                      try {
                        await actions.pay.mutateAsync({ ids: s.items.map((i) => i.id), from: fromId, on })
                        setPaying(null); setOpen(null); onResult('Pagamento registrado.', '')
                      } catch (e) { onResult('', (e as Error).message) }
                    }}>{actions.pay.isPending ? 'Pagando…' : `Confirmar pagamento de ${formatBRL(s.total)}`}</button>
                  <button className="btn" onClick={() => setPaying(null)}>Cancelar</button>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
