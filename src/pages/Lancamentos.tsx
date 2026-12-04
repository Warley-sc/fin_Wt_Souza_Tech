import { useState } from 'react'
import { Drop } from '../components/Drop'
import { PeriodBar } from '../components/PeriodBar'
import type { Env } from '../data/balances'
import { usePeriod } from '../data/PeriodContext'
import { TxRow } from '../components/TxRow'
import { useTransactions } from '../data/transactions'
import { blankForm, TransactionForm, type FormState } from './TransactionForm'

export function Lancamentos({ env }: { env: Env }) {
  const { period, today } = usePeriod()
  const list = useTransactions(env, period.from, period.to)
  const [form, setForm] = useState<FormState | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')

  if (form) {
    return (
      <TransactionForm
        key={form.id ?? form.group ?? 'novo'}
        initial={form}
        onCancel={() => setForm(null)}
        onDone={(m) => {
          setForm(null)
          setOk(m)
          setError('')
        }}
      />
    )
  }

  const q = query.trim().toLowerCase()
  const rows = (list.data ?? []).filter((t) => {
    if (filter === 'pend' ? t.status !== 'pendente' || t.kind === 'transferencia' : filter !== 'all' && t.kind !== filter) return false
    return !q || `${t.description} ${t.category_name ?? ''} ${t.category_parent_name ?? ''}`.toLowerCase().includes(q)
  })

  return (
    <>
      <PeriodBar />
      <button className="btn on primary" onClick={() => { setOk(''); setError(''); setForm(blankForm(env, today)) }}>+ Novo lançamento</button>
      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      <section className="two">
        <label>
          Buscar
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Descrição ou categoria" />
        </label>
        <Drop label="Mostrar" value={filter} onPick={setFilter}
          options={[['all', 'Todos'], ['despesa', 'Despesas'], ['receita', 'Receitas'], ['transferencia', 'Transferências'], ['pend', 'Pendentes']]} />
      </section>

      <section className="card" style={{ padding: '6px 20px' }}>
        {list.isPending && <div className="row mut" role="status">Carregando…</div>}
        {list.isError && <div className="row err" role="alert">Não consegui carregar os lançamentos. {(list.error as Error).message}</div>}
        {list.data && rows.length === 0 && (
          <div className="row">{list.data.length === 0 ? 'Nenhum lançamento neste período.' : 'Nenhum lançamento com esse filtro.'}</div>
        )}
        {rows.map((t) => (
          <TxRow key={t.id} t={t} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)}
            onEdit={(f) => { setOk(''); setForm(f) }}
            onResult={(m, e) => { setOk(m); setError(e); if (m) setOpen(null) }} />
        ))}
      </section>
      {list.data && list.data.length >= 1000 && <div className="mut">Mostrando os 1.000 lançamentos mais recentes do período. Escolha um período menor para ver os demais.</div>}
    </>
  )
}
