import { useState } from 'react'
import { Statements } from '../components/Statements'
import { useBalances, type Env } from '../data/balances'
import { useCardActions, useCards, useInstallments } from '../data/cards'
import { useQuery } from '@tanstack/react-query'
import { CreditDebitChart } from '../components/CreditDebitChart'
import { fetchAllTransactions } from '../data/transactions'
import { creditVsDebit, groupStatements } from '../lib/cards'
import { formatBRL, sumBRL } from '../lib/money'
import { addMonths, dayMonth, monthEnd, monthOf, todayBR } from '../lib/period'

export function Cartoes({ env }: { env: Env }) {
  const cards = useCards(env)
  const inst = useInstallments(env)
  const balances = useBalances()
  const actions = useCardActions()
  const [name, setName] = useState('')
  const [closing, setClosing] = useState('')
  const [due, setDue] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [days, setDays] = useState<{ c: string; d: string }>({ c: '', d: '' })
  const [showPaid, setShowPaid] = useState(false)
  const m0 = monthOf(todayBR())
  const months = [-5, -4, -3, -2, -1, 0].map((n) => addMonths(m0, n))
  const spend = useQuery({
    queryKey: ['tx', 'credit-debit', env, months[0]],
    queryFn: () => fetchAllTransactions(env, months[0], monthEnd(m0)),
  })
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const result = (m: string, e: string) => { setOk(m); setError(e) }

  const validDay = (v: string) => /^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= 31
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setError(''); setOk('')
    try { await fn(); setOk(msg) } catch (e) { setError((e as Error).message) }
  }
  const add = () => {
    if (!name.trim()) return setError('Informe o nome do cartão (ex.: Nubank).')
    if (!validDay(closing) || !validDay(due)) return setError('Informe o dia de fechamento e o de vencimento (de 1 a 31).')
    return run(async () => { await actions.addCard.mutateAsync({ environment: env, name, closing_day: Number(closing), due_day: Number(due) }); setName(''); setClosing(''); setDue('') }, 'Cartão cadastrado.')
  }
  const saveDays = (id: string) => {
    if (!validDay(days.c) || !validDay(days.d)) return setError('Informe dias de 1 a 31.')
    return run(async () => { await actions.updateCard.mutateAsync({ id, closing_day: Number(days.c), due_day: Number(days.d) }); setEditing(null) }, 'Dias atualizados. Vale para as próximas compras.')
  }

  const cashAccounts = (balances.data ?? []).filter((b) => b.environment === env && (b.kind === 'carteira' || b.kind === 'caixa'))
  const all = inst.data ?? []
  const debtOf = (accountId: string) => -(balances.data?.find((b) => b.account_id === accountId)?.balance ?? 0)
  const loading = cards.isPending || inst.isPending || balances.isPending
  const failed = cards.error || inst.error || balances.error
  const open = (accountId: string) => groupStatements(all.filter((i) => i.account_id === accountId && !i.payment_transaction_id))
  const paid = (accountId: string) => groupStatements(all.filter((i) => i.account_id === accountId && i.payment_transaction_id)).reverse().slice(0, 12)
  const owed = all.filter((i) => i.account_kind === 'a_pagar')
  const owedAccount = owed[0]?.account_id

  return (
    <>
      <section className="card form">
        <h2>Novo cartão · {env}</h2>
        <div className="mut" style={{ marginBottom: 10 }}>Só o nome e os dias. Nunca peça nem digite número, validade ou CVV: o app não precisa.</div>
        <label>
          Nome
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Nubank" />
        </label>
        <div className="two" style={{ marginTop: 14 }}>
          <label>
            Dia do fechamento da fatura
            <input value={closing} onChange={(e) => setClosing(e.target.value)} inputMode="numeric" placeholder="Ex.: 10" maxLength={2} />
          </label>
          <label>
            Dia do vencimento
            <input value={due} onChange={(e) => setDue(e.target.value)} inputMode="numeric" placeholder="Ex.: 20" maxLength={2} />
          </label>
        </div>
        <div className="chips" style={{ marginTop: 14 }}>
          <button className="btn on primary" disabled={actions.addCard.isPending} onClick={add}>Cadastrar cartão</button>
        </div>
      </section>

      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {loading && <div className="mut" role="status">Carregando…</div>}
      {failed && <div className="err" role="alert">Não consegui carregar. {(failed as Error).message}</div>}

      {!loading && !failed && (
        <>
          <h2 style={{ margin: 0 }}>Cartão de débito</h2>
          {(balances.data ?? []).filter((b) => b.environment === env && b.kind === 'banco').length === 0 && <section className="card mut">Cadastre uma conta bancária em Contas e carteiras: o débito sai direto dela.</section>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {(balances.data ?? []).filter((b) => b.environment === env && b.kind === 'banco').map((b) => (
              <div className="plastic" key={b.account_id}>
                <svg viewBox="0 0 340 214" preserveAspectRatio="none" aria-hidden="true"><rect width="340" height="214" style={{ fill: 'var(--h2)' }} /><path d="M0 170C90 90 200 220 340 70V214H0Z" style={{ fill: 'var(--h3)' }} /><path d="M0 196C110 130 220 230 340 120V214H0Z" style={{ fill: 'var(--c3)' }} opacity=".8" /><rect x="24" y="66" width="46" height="34" rx="7" fill="#E5E7EB" /><path d="M24 77h14v12H24M70 77H56v12h14M38 66v34M56 66v34" stroke="#4B5563" fill="none" /></svg>
                <div style={{ left: 24, top: 20, right: 24, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>DÉBITO · {b.name}</div>
                <div style={{ left: 24, bottom: 18 }}><span style={{ fontSize: 11 }}>Saldo na conta</span><br /><strong style={{ fontSize: 20 }}>{formatBRL(b.balance)}</strong></div>
              </div>
            ))}
          </div>
          <h2 style={{ margin: 0 }}>Dinheiro em espécie</h2>
          {cashAccounts.length === 0 && <section className="card mut">Cadastre uma carteira em Contas e carteiras.</section>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {cashAccounts.map((b) => (
              <div className="plastic" key={b.account_id} style={{ background: 'var(--h1)' }}>
                <svg viewBox="0 0 340 214" preserveAspectRatio="none" aria-hidden="true"><rect width="340" height="214" style={{ fill: 'var(--h2)' }} /><rect x="22" y="44" width="296" height="126" rx="12" style={{ fill: 'var(--c4)' }} /><rect x="32" y="54" width="276" height="106" rx="8" fill="none" style={{ stroke: 'var(--h3)' }} strokeWidth="2" strokeDasharray="5 4" /><circle cx="170" cy="107" r="34" style={{ fill: 'var(--c2)' }} /><text x="170" y="118" textAnchor="middle" fontSize="28" fontWeight="700" style={{ fill: 'var(--h1)' }}>R$</text></svg>
                <div style={{ left: 24, top: 14, right: 24, fontWeight: 700, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.name}</div>
                <div style={{ left: 24, bottom: 10 }}><span style={{ fontSize: 11 }}>Em mãos </span><strong style={{ fontSize: 16 }}>{formatBRL(b.balance)}</strong></div>
              </div>
            ))}
          </div>
          <section className="card">
            <h2>Crédito, débito e dinheiro · últimos 6 meses</h2>
            {spend.isPending ? <div className="mut" role="status">Carregando…</div> : spend.error ? <div className="err" role="alert">Não consegui carregar os gastos.</div> : (
              <CreditDebitChart data={creditVsDebit(spend.data ?? [], new Set((cards.data ?? []).map((c) => c.id)), months, new Set(cashAccounts.map((b) => b.account_id)))} />
            )}
            <div className="mut" style={{ fontSize: 12, marginTop: 8 }}>Crédito: compras no cartão, pela data da compra. Débito: despesas pagas com a forma “Débito”. Dinheiro: despesas pagas em espécie.</div>
          </section>
          <h2 style={{ margin: 0 }}>Cartão de crédito</h2>
        </>
      )}
      {!loading && !failed && (cards.data ?? []).filter((c) => c.active).length === 0 && <section className="card">Nenhum cartão cadastrado.</section>}
      {!loading && !failed && (cards.data ?? []).filter((c) => c.active).map((c) => {
        const cur = [...open(c.id)].sort((a, b) => a.due_on.localeCompare(b.due_on))[0]
        return (
        <section className="card" key={c.id} style={{ padding: '6px 20px 10px' }}>
          <div className="plastic" style={{ marginTop: 14 }}>
            <svg viewBox="0 0 340 214" preserveAspectRatio="none" aria-hidden="true"><rect width="340" height="214" style={{ fill: 'var(--h1)' }} /><circle cx="300" cy="20" r="130" style={{ fill: 'var(--h3)' }} opacity=".75" /><circle cx="330" cy="200" r="100" style={{ fill: 'var(--c2)' }} opacity=".45" /><rect x="24" y="66" width="46" height="34" rx="7" fill="#FCD34D" /><path d="M24 77h14v12H24M70 77H56v12h14M38 66v34M56 66v34" stroke="#92400E" fill="none" /><path d="M84 72q8 11 0 22M92 68q13 15 0 30M100 64q18 19 0 38" stroke="#FFFFFF" strokeWidth="2" fill="none" /></svg>
            <div style={{ left: 24, top: 20, fontWeight: 700, right: 24, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</div>
            <div style={{ left: 24, top: '56%', fontSize: 12 }}>Fecha dia {c.closing_day ?? '?'} · vence dia {c.due_day ?? '?'}</div>
            <div style={{ left: 24, bottom: 18 }}><span style={{ fontSize: 11 }}>Fatura atual{cur ? ` · vence ${dayMonth(cur.due_on)}` : ''}</span><br /><strong style={{ fontSize: 20 }}>{formatBRL(cur?.total ?? 0)}</strong></div>
            <div style={{ right: 22, bottom: 20, fontSize: 11, textAlign: 'right' }}>Total em aberto<br /><strong style={{ fontSize: 13 }}>{formatBRL(debtOf(c.id))}</strong></div>
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px' }}>
              <h2 style={{ fontSize: 16, margin: 0 }}>{c.name}</h2>
              <div className="mut" style={{ fontSize: 12 }}>Fecha dia {c.closing_day ?? '?'} · vence dia {c.due_day ?? '?'}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="mut" style={{ fontSize: 12 }}>Falta pagar</div>
              <strong>{formatBRL(debtOf(c.id))}</strong>
            </div>
            <button className="btn" onClick={() => { setEditing(editing === c.id ? null : c.id); setDays({ c: String(c.closing_day ?? ''), d: String(c.due_day ?? '') }) }}>Dias</button>
            <button className="btn" onClick={() => run(() => actions.updateCard.mutateAsync({ id: c.id, active: false }), 'Cartão desativado. O histórico continua.')}>Desativar</button>
          </div>
          {editing === c.id && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
              <label>Fechamento<input value={days.c} onChange={(e) => setDays({ ...days, c: e.target.value })} inputMode="numeric" maxLength={2} style={{ width: 80 }} /></label>
              <label>Vencimento<input value={days.d} onChange={(e) => setDays({ ...days, d: e.target.value })} inputMode="numeric" maxLength={2} style={{ width: 80 }} /></label>
              <button className="btn on primary" onClick={() => saveDays(c.id)}>Salvar</button>
              <button className="btn" onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          )}
          <div className="mut" style={{ fontSize: 12, padding: '10px 0 0' }}>Faturas em aberto</div>
          <Statements list={open(c.id)} env={env} empty="Nenhuma fatura em aberto." onResult={result} />
          {showPaid && paid(c.id).length > 0 && (<>
            <div className="mut" style={{ fontSize: 12, padding: '10px 0 0' }}>Pagas recentemente</div>
            <Statements list={paid(c.id)} env={env} empty="" onResult={result} />
          </>)}
        </section>
        )
      })}

      {!loading && !failed && owed.length > 0 && owedAccount && (
        <section className="card" style={{ padding: '6px 20px' }}>
          <div className="row">
            <div style={{ flex: 1 }}>
              <h2 style={{ fontSize: 16, margin: 0 }}>A pagar (parcelado sem cartão)</h2>
              <div className="mut" style={{ fontSize: 12 }}>Compras parceladas em PIX, boleto ou dinheiro</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="mut" style={{ fontSize: 12 }}>Falta pagar</div>
              <strong>{formatBRL(sumBRL(owed.filter((i) => !i.payment_transaction_id).map((i) => i.amount)))}</strong>
            </div>
          </div>
          <Statements list={groupStatements(owed.filter((i) => !i.payment_transaction_id))} env={env} empty="Nada em aberto." onResult={result} />
          {showPaid && <Statements list={groupStatements(owed.filter((i) => i.payment_transaction_id)).reverse().slice(0, 12)} env={env} empty="" onResult={result} />}
        </section>
      )}

      {!loading && !failed && (
        <button className="btn" onClick={() => setShowPaid(!showPaid)}>{showPaid ? 'Esconder faturas pagas' : 'Mostrar faturas pagas'}</button>
      )}
      <div className="mut">Compre no cartão em Lançamentos &gt; Novo lançamento &gt; “Como foi pago”. A compra conta inteira como despesa na data da compra; pagar a fatura não é nova despesa.</div>
    </>
  )
}
