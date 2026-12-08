import { useState } from 'react'
import { useTxInstallments } from '../data/cards'
import type { Tx } from '../data/transactions'
import { useTxActions } from '../data/transactions'
import { formatBRL } from '../lib/money'
import { dayMonth, fullDate } from '../lib/period'
import { formFromTx, type FormState } from '../pages/TransactionForm'
import { TxReceipts } from './Receipts'

export function statusText(t: Tx): string {
  if (t.kind === 'transferencia') return 'Transferência'
  if (t.status === 'pendente') return t.kind === 'receita' ? 'A receber' : 'A pagar'
  return t.kind === 'receita' ? 'Recebido' : 'Pago'
}

// Uma linha de lançamento, com detalhes, comprovantes e ações (pagar, editar, duplicar, excluir).
export function TxRow({ t, open, onToggle, onEdit, onResult, showEnv = false }: {
  t: Tx
  open: boolean
  onToggle: () => void
  onEdit: (f: FormState) => void
  onResult: (ok: string, error: string) => void
  showEnv?: boolean
}) {
  const actions = useTxActions()
  const installs = useTxInstallments(open && t.kind === 'despesa' ? t.id : undefined)
  const parcels = installs.data ?? []
  const [confirm, setConfirm] = useState(false)
  const transfer = t.kind === 'transferencia'
  const color = transfer ? 'var(--mut)' : t.kind === 'receita' ? 'var(--up)' : 'var(--down)'
  const detail = [
    statusText(t),
    transfer ? `${t.from_account_name ?? '?'} → ${t.to_account_name ?? '?'}` : [t.payment_method, t.account_name].filter(Boolean).join(' · '),
    t.category_parent_name ? `${t.category_parent_name} / ${t.category_name}` : '',
    t.due_on ? `Vence ${fullDate(t.due_on)}` : '',
    t.notes ?? '',
  ].filter(Boolean).join(' · ')

  const act = async (run: () => Promise<unknown>, message: string) => {
    try {
      await run()
      setConfirm(false)
      onResult(message, '')
    } catch (e) {
      onResult('', (e as Error).message)
    }
  }
  const duplicate = () => {
    const f = formFromTx(t)
    if (transfer) {
      return actions.transfer.mutateAsync({ from_account_id: f.account, to_account_id: f.to, description: t.description, occurred_on: t.occurred_on, amount: String(t.amount), notes: t.notes ?? '' })
    }
    return actions.save.mutateAsync({
      environment: t.environment, kind: t.kind === 'receita' ? 'receita' : 'despesa', description: t.description, occurred_on: t.occurred_on, amount: String(t.amount),
      account_id: t.account_id ?? '', category_id: t.category_id, payment_method_id: t.payment_method_id, status: t.status, due_on: t.due_on, notes: t.notes ?? '',
    })
  }

  return (
    <div className="row">
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0, flex: '1 1 200px' }}>
        <div className="ico" style={{ background: 'var(--card2)', color }}>{transfer ? '⇄' : t.kind === 'receita' ? '↑' : '↓'}</div>
        <div style={{ minWidth: 0 }}>
          {t.description}
          <div className="mut" style={{ fontSize: 12 }}>
            {dayMonth(t.occurred_on)}{showEnv ? ` · ${t.environment}` : ''} · {transfer ? 'Transferência' : (t.category_parent_name ?? t.category_name ?? 'Sem categoria')}
            {t.status === 'pendente' && !transfer ? ` · ${statusText(t)}` : ''}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginLeft: 'auto' }}>
        <strong style={{ color }}>{formatBRL(t.amount)}</strong>
        <button className="btn" aria-label={`Detalhes de ${t.description}`} aria-expanded={open} onClick={() => { setConfirm(false); onToggle() }}>⋯</button>
      </div>
      {open && (
        <div style={{ flexBasis: '100%' }}>
          <div className="mut">{detail}</div>
          {parcels.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="mut" style={{ fontSize: 12, marginBottom: 4 }}>Parcelas · {parcels[0].account_name}</div>
              {parcels.map((i) => (
                <div key={i.id} style={{ display: 'flex', gap: 10, fontSize: 13 }}>
                  <span style={{ flex: 1 }}>{i.number}/{i.total_count} · vence {fullDate(i.due_on)}</span>
                  <span className="mut">{i.paid_on ? `paga em ${fullDate(i.paid_on)}` : 'em aberto'}</span>
                  <strong>{formatBRL(i.amount)}</strong>
                </div>
              ))}
            </div>
          )}
          <TxReceipts txId={t.id} addTo={t.environment} />
          <div className="chips" style={{ marginTop: 10 }}>
            {!transfer && t.status === 'pendente' && (
              <button className="btn" disabled={actions.pay.isPending} onClick={() => act(() => actions.pay.mutateAsync(t.id), t.kind === 'receita' ? 'Marcado como recebido.' : 'Marcado como pago.')}>
                {t.kind === 'receita' ? 'Marcar recebido' : 'Marcar pago'}
              </button>
            )}
            {parcels.length === 0 && <button className="btn" onClick={() => onEdit(formFromTx(t))}>Editar</button>}
            {parcels.length === 0 && <button className="btn" onClick={() => act(duplicate, 'Lançamento duplicado.')}>Duplicar</button>}
            <button className="btn" style={confirm ? { color: 'var(--down)', borderColor: 'var(--down)' } : undefined}
              onClick={() => (confirm ? act(() => actions.remove.mutateAsync(t.id), 'Lançamento excluído.') : setConfirm(true))}>
              {confirm ? 'Confirmar exclusão' : 'Excluir'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
