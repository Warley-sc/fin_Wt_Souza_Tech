import { useState } from 'react'
import type { Env } from '../data/balances'
import { useBudgetActions, useBudgets } from '../data/budgets'
import { useCategories } from '../data/catalog'
import { useReport } from '../data/transactions'
import { centsToNumeric, formatBRL, parseBRL, sumBRL, toInputText } from '../lib/money'
import { addMonths, monthEnd, monthOf, monthYear, todayBR } from '../lib/period'
import { categoryTotals } from '../lib/report'

// Situação de um orçamento: até 80% ok, de 80% a 100% atenção, acima disso estourou.
export function budgetState(spent: number, limit: number): { pct: number; tone: 'ok' | 'warn' | 'over'; text: string } {
  const pct = limit > 0 ? (spent / limit) * 100 : 0
  if (pct > 100) return { pct, tone: 'over', text: `Estourou em ${formatBRL(sumBRL([spent, -limit]))}` }
  if (pct >= 80) return { pct, tone: 'warn', text: `Atenção: sobram ${formatBRL(sumBRL([limit, -spent]))}` }
  return { pct, tone: 'ok', text: `Sobram ${formatBRL(sumBRL([limit, -spent]))}` }
}
const TONE = { ok: 'var(--up)', warn: 'var(--acc)', over: 'var(--down)' }

export function Orcamentos({ env }: { env: Env }) {
  const [month, setMonth] = useState(monthOf(todayBR()))
  const cats = useCategories()
  const budgets = useBudgets(env)
  const report = useReport(env, month, monthEnd(month))
  const actions = useBudgetActions()
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')

  const top = (cats.data ?? []).filter((c) => c.environment === env && c.kind === 'despesa' && !c.parent_id && c.active)
  const spentBy = new Map(categoryTotals(report.data ?? [], [month]).map((t) => [t.id, t.total]))
  const limits = new Map((budgets.data ?? []).map((b) => [b.category_id, b]))
  const totalLimit = sumBRL([...limits.values()].filter((b) => top.some((c) => c.id === b.category_id)).map((b) => b.amount))
  const totalSpent = sumBRL(top.filter((c) => limits.has(c.id)).map((c) => spentBy.get(c.id) ?? 0))
  const loading = cats.isPending || budgets.isPending || report.isPending
  const failed = cats.error || budgets.error || report.error

  const start = (id: string, current?: number) => { setEditing(id); setText(current ? toInputText(current) : ''); setError(''); setOk('') }
  async function save(categoryId: string) {
    const cents = parseBRL(text)
    if (!cents || cents <= 0) return setError('Informe um valor maior que zero, como 800,00.')
    try {
      await actions.save.mutateAsync({ env, category_id: categoryId, amount: centsToNumeric(cents), id: limits.get(categoryId)?.id })
      setEditing(null); setOk('Orçamento salvo.'); setError('')
    } catch (e) { setError((e as Error).message) }
  }
  async function remove(id: string) {
    try { await actions.remove.mutateAsync(id); setEditing(null); setOk('Orçamento removido.'); setError('') } catch (e) { setError((e as Error).message) }
  }

  return (
    <>
      <section className="hero">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="btn" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
          <strong style={{ flex: 1, textAlign: 'center' }}>{monthYear(month)}</strong>
          <button className="btn" aria-label="Próximo mês" onClick={() => setMonth(addMonths(month, 1))}>›</button>
        </div>
        <div className="grid" style={{ marginTop: 16, gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 12 }}>
          <div>Orçado<div className="big" style={{ fontSize: 18 }}>{formatBRL(totalLimit)}</div></div>
          <div>Gasto nessas categorias<div className="big" style={{ fontSize: 18 }}>{formatBRL(totalSpent)}</div></div>
        </div>
        <div style={{ fontSize: 12, opacity: 0.8, marginTop: 8 }}>O gasto inclui pendentes e soma as subcategorias na categoria principal. O limite vale para todos os meses.</div>
      </section>
      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {loading && <div className="mut" role="status">Carregando…</div>}
      {failed && <div className="err" role="alert">Não consegui carregar. {(failed as Error).message}</div>}

      {!loading && !failed && (
        <section className="card" style={{ padding: '6px 20px' }}>
          {top.length === 0 && <div className="row">Nenhuma categoria de despesa ativa.</div>}
          {top.map((c) => {
            const b = limits.get(c.id)
            const spent = spentBy.get(c.id) ?? 0
            const st = b ? budgetState(spent, b.amount) : null
            return (
              <div className="row" key={c.id} style={{ flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                  {c.name}
                  <div className="mut" style={{ fontSize: 12 }}>
                    {b ? `${formatBRL(spent)} de ${formatBRL(b.amount)}` : `${formatBRL(spent)} gastos · sem limite`}
                  </div>
                </div>
                {editing === c.id ? (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input aria-label={`Limite de ${c.name}`} value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" placeholder="0,00" style={{ width: 110 }} autoFocus />
                    <button className="btn on primary" disabled={actions.save.isPending} onClick={() => save(c.id)}>Salvar</button>
                    {b && <button className="btn" onClick={() => remove(b.id)}>Remover</button>}
                    <button className="btn" onClick={() => setEditing(null)}>Cancelar</button>
                  </div>
                ) : (
                  <button className="btn" onClick={() => start(c.id, b?.amount)}>{b ? 'Editar limite' : 'Definir limite'}</button>
                )}
                {st && (
                  <div style={{ flexBasis: '100%' }}>
                    <div role="progressbar" aria-label={`${c.name}: ${Math.round(st.pct)}% do limite`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(st.pct))}
                      style={{ height: 8, borderRadius: 8, background: 'var(--card2)', overflow: 'hidden', marginTop: 8 }}>
                      <div style={{ width: `${Math.min(100, st.pct)}%`, height: '100%', background: TONE[st.tone] }} />
                    </div>
                    <div style={{ fontSize: 12, marginTop: 4, color: TONE[st.tone] }}>{Math.round(st.pct)}% · {st.text}</div>
                  </div>
                )}
              </div>
            )
          })}
        </section>
      )}
    </>
  )
}
