import { useState } from 'react'
import { Drop } from '../components/Drop'
import { CASH_KINDS, useBalances, type Env } from '../data/balances'
import { useCategories } from '../data/catalog'
import { useRecurrenceActions, useRecurrences, type Recurrence } from '../data/recurrences'
import { centsToNumeric, formatBRL, parseBRL, toInputText } from '../lib/money'
import { fullDate, todayBR } from '../lib/period'
import { FREQ_LABEL, nextDate, type Frequency } from '../lib/recurrence'

export function Recorrencias({ env }: { env: Env }) {
  const list = useRecurrences(env)
  const balances = useBalances()
  const cats = useCategories()
  const actions = useRecurrenceActions()
  const today = todayBR()
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<string | null>(null)
  const [newAmount, setNewAmount] = useState('')
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const [kind, setKind] = useState<'despesa' | 'receita'>('despesa')
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [accId, setAccId] = useState('')
  const [catId, setCatId] = useState('')
  const [freq, setFreq] = useState<Frequency>('mensal')
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState('')

  const cash = (balances.data ?? []).filter((a) => a.environment === env && CASH_KINDS.includes(a.kind))
  const account = cash.find((a) => a.account_id === accId)?.account_id ?? cash[0]?.account_id ?? ''
  const catOptions = (cats.data ?? []).filter((c) => c.environment === env && c.kind === kind && c.active)
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setError(''); setOk('')
    try { await fn(); setOk(msg); return true } catch (e) { setError((e as Error).message); return false }
  }

  async function create() {
    const v = parseBRL(amount)
    if (!desc.trim()) return setError('Descreva a conta, como Aluguel.')
    if (!v) return setError('Informe o valor, como 1.500,00.')
    if (!account) return setError('Cadastre uma conta ou carteira antes.')
    if (end && end < start) return setError('A data final não pode ser antes da primeira data.')
    if (await run(() => actions.create.mutateAsync({
      environment: env, kind, description: desc.trim(), amount: centsToNumeric(v), account_id: account, category_id: catId || null, frequency: freq, start_on: start, end_on: end || null,
    }), 'Conta fixa criada. Os lançamentos dos próximos 35 dias já aparecem como pendentes.')) { setDesc(''); setAmount(''); setEnd('') }
  }
  async function saveAmount(r: Recurrence) {
    const v = parseBRL(newAmount)
    if (!v) return setError('Valor inválido. Use um valor como 1.600,00.')
    if (await run(() => actions.patch.mutateAsync({ id: r.id, amount: centsToNumeric(v) }), 'Valor atualizado para as próximas ocorrências.')) setEdit(null)
  }

  const row = (r: Recurrence) => {
    const next = nextDate(r.start_on, r.frequency, r.generated_count, r.end_on)
    const acc = cash.find((a) => a.account_id === r.account_id)
    return (
      <div className="row" key={r.id} style={{ flexWrap: 'wrap', opacity: r.active ? 1 : 0.6 }}>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <strong>{r.description}</strong>
          <div className="mut" style={{ fontSize: 12 }}>
            {r.kind === 'despesa' ? 'A pagar' : 'A receber'} {FREQ_LABEL[r.frequency]}{acc ? ` · ${acc.name}` : ''}
            {r.end_on ? ` · até ${fullDate(r.end_on)}` : ''}
          </div>
          <div className="mut" style={{ fontSize: 12 }}>
            {!r.active ? 'Pausada' : next ? `Próxima a criar: ${fullDate(next)}` : 'Série encerrada'}
          </div>
        </div>
        <strong style={{ color: r.kind === 'despesa' ? 'var(--down)' : 'var(--up)' }}>{formatBRL(r.amount)}</strong>
        <div className="chips">
          <button className="btn" onClick={() => { setEdit(edit === r.id ? null : r.id); setNewAmount(toInputText(r.amount)); setError(''); setOk('') }}>Mudar valor</button>
          <button className="btn" onClick={() => run(() => actions.patch.mutateAsync({ id: r.id, active: !r.active }), r.active ? 'Pausada. Nada novo será criado.' : 'Reativada.')}>{r.active ? 'Pausar' : 'Reativar'}</button>
          <button className="btn" style={confirmDel === r.id ? { color: 'var(--down)' } : undefined}
            onClick={() => (confirmDel === r.id ? run(() => actions.remove.mutateAsync(r.id), 'Conta fixa apagada. Os lançamentos já criados continuam em Lançamentos.') : setConfirmDel(r.id))}>{confirmDel === r.id ? 'Confirmar: apagar' : 'Apagar'}</button>
        </div>
        {edit === r.id && (
          <div style={{ flexBasis: '100%' }} className="two">
            <label>Novo valor (R$)<input value={newAmount} onChange={(e) => setNewAmount(e.target.value)} inputMode="decimal" autoFocus /></label>
            <div className="chips" style={{ alignSelf: 'end' }}>
              <button className="btn on primary" disabled={actions.patch.isPending} onClick={() => saveAmount(r)}>Salvar</button>
              <button className="btn" onClick={() => setEdit(null)}>Cancelar</button>
            </div>
            <div className="mut" style={{ fontSize: 12 }}>Vale para as próximas. O que já foi criado como pendente fica com o valor antigo; edite em Lançamentos se precisar.</div>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <div className="mut">Contas que se repetem, como aluguel, internet ou salário. Ao abrir o Painel, o app cria os lançamentos dos próximos 35 dias como <strong>pendentes</strong>. Você marca como pago ou recebido quando acontecer, e eles aparecem no Calendário.</div>
      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {list.isPending && <div className="mut" role="status">Carregando…</div>}
      {list.error && <div className="err" role="alert">Não consegui carregar. {(list.error as Error).message}</div>}
      {list.data && (
        <section className="card" style={{ padding: '6px 20px' }}>
          {list.data.length === 0 && <div className="row mut">Nenhuma conta fixa ainda. Crie a primeira abaixo.</div>}
          {list.data.map(row)}
        </section>
      )}
      <section className="card form">
        <h2>Nova conta fixa · {env}</h2>
        <div className="chips">
          <button className={`btn${kind === 'despesa' ? ' on' : ''}`} aria-pressed={kind === 'despesa'} onClick={() => { setKind('despesa'); setCatId('') }}>Despesa</button>
          <button className={`btn${kind === 'receita' ? ' on' : ''}`} aria-pressed={kind === 'receita'} onClick={() => { setKind('receita'); setCatId('') }}>Receita</button>
        </div>
        <div className="two" style={{ marginTop: 10 }}>
          <label>Descrição<input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={120} placeholder="Ex.: Aluguel" /></label>
          <label>Valor (R$)<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="1.500,00" /></label>
          <Drop label={kind === 'despesa' ? 'Paga com' : 'Cai em'} value={account} options={cash.map((c): [string, string] => [c.account_id, c.name])} onPick={setAccId} />
          <Drop label="Categoria (opcional)" value={catId} placeholder="Sem categoria" options={catOptions.map((c): [string, string] => [c.id, c.name])} onPick={setCatId} />
          <Drop label="Repete" value={freq} options={(Object.keys(FREQ_LABEL) as Frequency[]).map((f): [string, string] => [f, FREQ_LABEL[f]])} onPick={(f) => setFreq(f as Frequency)} />
          <label>Primeira data<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label>Termina em (opcional)<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        </div>
        <div className="mut" style={{ fontSize: 12, marginTop: 8 }}>Se a primeira data já passou, o app começa na próxima data de hoje em diante e não cria lançamentos atrasados. Dia 31 vira o último dia dos meses mais curtos.</div>
        <div className="chips" style={{ marginTop: 14 }}>
          <button className="btn on primary" disabled={actions.create.isPending} onClick={create}>Criar conta fixa</button>
        </div>
      </section>
    </>
  )
}
