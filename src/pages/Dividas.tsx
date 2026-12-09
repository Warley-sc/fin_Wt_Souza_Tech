import { useState } from 'react'
import { Drop } from '../components/Drop'
import { Statements } from '../components/Statements'
import { ASSET_KINDS, useBalances, type Env } from '../data/balances'
import { useCardActions, useInstallments } from '../data/cards'
import { groupStatements } from '../lib/cards'
import { centsToNumeric, formatBRL, parseBRL, sumBRL } from '../lib/money'
import { fullDate, todayBR } from '../lib/period'

export function Dividas({ env }: { env: Env }) {
  const balances = useBalances()
  const inst = useInstallments(env)
  const actions = useCardActions()
  const [name, setName] = useState('')
  const [principal, setPrincipal] = useState('')
  const [n, setN] = useState('')
  const [each, setEach] = useState('')
  const [first, setFirst] = useState('')
  const [received, setReceived] = useState(todayBR())
  const [into, setInto] = useState('')
  const [notes, setNotes] = useState('')
  const [showPaid, setShowPaid] = useState<string | null>(null)
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')

  const accounts = (balances.data ?? []).filter((a) => a.environment === env && ASSET_KINDS.includes(a.kind) && a.kind !== 'investimento')
  const debts = (balances.data ?? []).filter((a) => a.environment === env && a.kind === 'emprestimo')
  const all = inst.data ?? []
  const loading = balances.isPending || inst.isPending
  const failed = balances.error || inst.error

  const pCents = parseBRL(principal)
  const eCents = parseBRL(each)
  const count = Number(n)
  const total = eCents && count ? (eCents * count) / 100 : 0
  const interest = pCents && total ? (total * 100 - pCents) / 100 : 0
  const preview =
    pCents && eCents && count > 0 && interest >= 0
      ? `Você vai pagar ${formatBRL(total)} no total: ${formatBRL(interest)} de juros (${((interest / (pCents / 100)) * 100).toFixed(1).replace('.', ',')}% do valor).`
      : ''

  async function save() {
    setError(''); setOk('')
    if (!name.trim()) return setError('Informe o nome da dívida (ex.: Empréstimo Banco X).')
    if (!pCents || pCents <= 0) return setError('Informe o valor da dívida, como 5.000,00.')
    if (!Number.isInteger(count) || count < 1 || count > 120) return setError('Informe o número de parcelas (de 1 a 120).')
    if (!eCents || eCents <= 0) return setError('Informe o valor de cada parcela.')
    if (eCents * count < pCents) return setError('As parcelas somam menos que o valor da dívida. Confira os valores.')
    if (!first || !received) return setError('Informe o vencimento da primeira parcela e a data.')
    try {
      await actions.createDebt.mutateAsync({
        environment: env, name: name.trim(), principal: centsToNumeric(pCents), installments: count, amount: centsToNumeric(eCents),
        first_due_on: first, received_on: received, into: into || null, notes,
      })
      setName(''); setPrincipal(''); setN(''); setEach(''); setFirst(''); setNotes(''); setInto('')
      setOk('Dívida cadastrada.')
    } catch (e) { setError((e as Error).message) }
  }
  const result = (m: string, e: string) => { setOk(m); setError(e) }
  const owedTotal = sumBRL(debts.map((d) => -d.balance))

  return (
    <>
      <section className="card form">
        <h2>Nova dívida ou empréstimo · {env}</h2>
        <label>
          Nome
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Empréstimo Banco X" />
        </label>
        <div className="two" style={{ marginTop: 14 }}>
          <label>
            Valor da dívida (R$)
            <input value={principal} onChange={(e) => setPrincipal(e.target.value)} inputMode="decimal" placeholder="5.000,00" />
          </label>
          <label>
            Número de parcelas
            <input value={n} onChange={(e) => setN(e.target.value)} inputMode="numeric" placeholder="10" maxLength={3} />
          </label>
          <label>
            Valor de cada parcela (R$)
            <input value={each} onChange={(e) => setEach(e.target.value)} inputMode="decimal" placeholder="550,00" />
          </label>
          <label>
            Vencimento da 1ª parcela
            <input type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
          </label>
          <Drop label="Dinheiro entrou em" value={into} placeholder="Dívida que já existia (sem entrada)"
            options={[['', 'Dívida que já existia (sem entrada)'], ...accounts.map((a): [string, string] => [a.account_id, a.name])]} onPick={setInto} />
          <label>
            {into ? 'Data em que recebeu' : 'Data do saldo inicial'}
            <input type="date" value={received} onChange={(e) => setReceived(e.target.value)} />
          </label>
        </div>
        <label style={{ marginTop: 14 }}>
          Observações (opcional)
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
        </label>
        {preview && <div className="field mut" role="status">{preview}</div>}
        <div className="mut" style={{ margin: '10px 0' }}>
          Receber empréstimo não é receita: o dinheiro entra na conta e a dívida aparece como “Falta pagar”. Ao pagar, só os juros contam como despesa.
          Se já devia antes de usar o app, deixe “sem entrada” e informe o que falta pagar hoje.
        </div>
        <div className="chips">
          <button className="btn on primary" disabled={actions.createDebt.isPending} onClick={save}>{actions.createDebt.isPending ? 'Salvando…' : 'Cadastrar dívida'}</button>
        </div>
      </section>

      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {loading && <div className="mut" role="status">Carregando…</div>}
      {failed && <div className="err" role="alert">Não consegui carregar. {(failed as Error).message}</div>}
      {!loading && !failed && debts.length === 0 && <section className="card">Nenhuma dívida cadastrada.</section>}
      {!loading && !failed && debts.length > 0 && <div className="mut">Falta pagar no total: <strong>{formatBRL(owedTotal)}</strong></div>}

      {!loading && !failed && debts.map((d) => {
        const mine = all.filter((i) => i.account_id === d.account_id)
        const paidCount = mine.filter((i) => i.payment_transaction_id).length
        const next = mine.find((i) => !i.payment_transaction_id)
        const left = -d.balance
        return (
          <section className="card" key={d.account_id} style={{ padding: '6px 20px' }}>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 200px' }}>
                <h2 style={{ fontSize: 16, margin: 0 }}>{d.name}</h2>
                <div className="mut" style={{ fontSize: 12 }}>
                  {mine.length ? `${paidCount} de ${mine.length} parcelas pagas` : ''}{next ? ` · próxima vence ${fullDate(next.due_on)}` : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="mut" style={{ fontSize: 12 }}>{left > 0 ? 'Falta pagar' : 'Quitada'}</div>
                <strong>{formatBRL(Math.max(left, 0))}</strong>
              </div>
            </div>
            {mine.length > 0 && (
              <div role="progressbar" aria-label={`${d.name}: ${paidCount} de ${mine.length} parcelas pagas`} aria-valuemin={0} aria-valuemax={mine.length} aria-valuenow={paidCount}
                style={{ height: 8, borderRadius: 8, background: 'var(--card2)', overflow: 'hidden' }}>
                <div style={{ width: `${(paidCount / mine.length) * 100}%`, height: '100%', background: 'var(--up)' }} />
              </div>
            )}
            <div className="mut" style={{ fontSize: 12, padding: '10px 0 0' }}>Parcelas em aberto</div>
            <Statements list={groupStatements(mine.filter((i) => !i.payment_transaction_id))} env={env} empty="Nenhuma parcela em aberto." onResult={result} />
            {paidCount > 0 && (
              <>
                <button className="btn" style={{ margin: '10px 0' }} onClick={() => setShowPaid(showPaid === d.account_id ? null : d.account_id)}>
                  {showPaid === d.account_id ? 'Esconder parcelas pagas' : 'Mostrar parcelas pagas'}
                </button>
                {showPaid === d.account_id && <Statements list={groupStatements(mine.filter((i) => i.payment_transaction_id)).reverse()} env={env} empty="" onResult={result} />}
              </>
            )}
          </section>
        )
      })}
    </>
  )
}
