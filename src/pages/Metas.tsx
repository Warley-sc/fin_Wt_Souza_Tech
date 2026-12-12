import { useState } from 'react'
import { Drop } from '../components/Drop'
import { PrintButton } from '../components/PrintButton'
import { CASH_KINDS, useBalances, type Env } from '../data/balances'
import { useGoalActions, useGoals } from '../data/goals'
import { goalStatus, type Goal } from '../lib/goals'
import { centsToNumeric, formatBRL, parseBRL, toInputText } from '../lib/money'
import { fullDate, todayBR } from '../lib/period'

export function Metas({ env }: { env: Env }) {
  const goals = useGoals(env)
  const balances = useBalances()
  const actions = useGoalActions()
  const today = todayBR()
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const [showOff, setShowOff] = useState(false)
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [date, setDate] = useState('')
  const [track, setTrack] = useState('manual')
  const [start, setStart] = useState('')

  const accounts = (balances.data ?? []).filter((a) => a.environment === env && (CASH_KINDS.includes(a.kind) || a.kind === 'investimento'))
  const balanceOf = (id: string | null) => (id ? (balances.data ?? []).find((a) => a.account_id === id)?.balance ?? null : null)
  const list = goals.data ?? []
  const on = list.filter((g) => g.active)
  const off = list.filter((g) => !g.active)

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setError(''); setOk('')
    try { await fn(); setOk(msg); return true } catch (e) { setError((e as Error).message); return false }
  }

  async function create() {
    const t = parseBRL(target)
    if (!name.trim()) return setError('Dê um nome para a meta.')
    if (!t) return setError('Informe o valor da meta, como 5.000,00.')
    const s = track === 'manual' ? parseBRL(start || '0') : 0
    if (s === null) return setError('Valor já guardado inválido. Use um valor como 300,00.')
    if (date && date < today) return setError('A data da meta já passou. Escolha uma data de hoje em diante, ou deixe vazio.')
    if (await run(() => actions.create.mutateAsync({
      environment: env, name: name.trim(), target_amount: centsToNumeric(t), target_on: date || null, account_id: track === 'manual' ? null : track, manual_amount: centsToNumeric(s),
    }), 'Meta criada.')) { setName(''); setTarget(''); setDate(''); setStart(''); setTrack('manual') }
  }
  async function saveAmount(g: Goal) {
    const v = parseBRL(amount || '0')
    if (v === null) return setError('Valor inválido. Use um valor como 800,00.')
    if (await run(() => actions.patch.mutateAsync({ id: g.id, manual_amount: centsToNumeric(v) }), 'Valor guardado atualizado.')) setEdit(null)
  }

  const row = (g: Goal) => {
    const s = goalStatus(g, balanceOf(g.account_id), today)
    const acc = g.account_id ? accounts.find((a) => a.account_id === g.account_id) : null
    return (
      <div className="row" key={g.id} style={{ flexWrap: 'wrap', opacity: g.active ? 1 : 0.6 }}>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <strong>{g.name}</strong>{s.done && <span style={{ color: 'var(--up)' }}> · meta batida</span>}{s.late && <span style={{ color: 'var(--down)' }}> · prazo passou</span>}
          <div className="mut" style={{ fontSize: 12 }}>
            {formatBRL(s.saved)} de {formatBRL(g.target_amount)} ({s.pct.toFixed(0)}%) · {acc ? `acompanha a conta ${acc.name}` : 'valor atualizado por você'}
            {g.target_on ? ` · até ${fullDate(g.target_on)}` : ''}
          </div>
          <div className="track" role="img" aria-label={`${s.pct.toFixed(0)}% da meta`} style={{ marginTop: 6 }}>
            <div style={{ width: `${s.pct}%`, height: '100%', background: s.done ? 'var(--up)' : 'var(--c1)' }} />
          </div>
          {!s.done && <div className="mut" style={{ fontSize: 12, marginTop: 4 }}>
            Faltam {formatBRL(s.remaining)}{s.monthly !== null ? ` · guardando cerca de ${formatBRL(s.monthly)} por mês em ${s.months} ${s.months === 1 ? 'mês' : 'meses'} (estimativa)` : ''}
          </div>}
        </div>
        <div className="chips">
          {!g.account_id && g.active && <button className="btn" onClick={() => { setEdit(edit === g.id ? null : g.id); setAmount(toInputText(g.manual_amount)); setError(''); setOk('') }}>Atualizar valor</button>}
          <button className="btn" onClick={() => run(() => actions.patch.mutateAsync({ id: g.id, active: !g.active }), g.active ? 'Meta desativada.' : 'Meta reativada.')}>{g.active ? 'Desativar' : 'Reativar'}</button>
          <button className="btn" style={confirmDel === g.id ? { color: 'var(--down)' } : undefined}
            onClick={() => (confirmDel === g.id ? run(() => actions.remove.mutateAsync(g.id), 'Meta apagada.') : setConfirmDel(g.id))}>{confirmDel === g.id ? 'Confirmar: apagar' : 'Apagar'}</button>
        </div>
        {edit === g.id && (
          <div style={{ flexBasis: '100%' }} className="two">
            <label>Quanto você já guardou (R$)<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" autoFocus /></label>
            <div className="chips" style={{ alignSelf: 'end' }}>
              <button className="btn on primary" disabled={actions.patch.isPending} onClick={() => saveAmount(g)}>Salvar</button>
              <button className="btn" onClick={() => setEdit(null)}>Cancelar</button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {goals.isPending && <div className="mut" role="status">Carregando…</div>}
      {goals.error && <div className="err" role="alert">Não consegui carregar. {(goals.error as Error).message}</div>}
      {goals.data && (
        <section className="card" style={{ padding: '6px 20px' }}>
          {on.length === 0 && <div className="row mut">Nenhuma meta ainda. Crie a primeira abaixo.</div>}
          {on.map(row)}
          {off.length > 0 && (
            <>
              <button className="btn" style={{ margin: '10px 0' }} onClick={() => setShowOff(!showOff)}>{showOff ? 'Esconder desativadas' : `Mostrar desativadas (${off.length})`}</button>
              {showOff && off.map(row)}
            </>
          )}
        </section>
      )}
      <section className="card form">
        <h2>Nova meta · {env}</h2>
        <div className="two">
          <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Reserva de emergência" /></label>
          <label>Valor da meta (R$)<input value={target} onChange={(e) => setTarget(e.target.value)} inputMode="decimal" placeholder="5.000,00" /></label>
          <label>Até quando (opcional)<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <Drop label="Como acompanhar" value={track} onPick={setTrack} options={[['manual', 'Eu atualizo o valor'], ...accounts.map((a): [string, string] => [a.account_id, `Conta: ${a.name}`])]} />
          {track === 'manual' && <label>Já guardado (opcional, R$)<input value={start} onChange={(e) => setStart(e.target.value)} inputMode="decimal" placeholder="0,00" /></label>}
        </div>
        <div className="mut" style={{ fontSize: 12, marginTop: 8 }}>Ao acompanhar uma conta, o progresso é o saldo dela. Em conta de investimento, é o valor investido (custo), não a cotação de hoje.</div>
        <div className="chips" style={{ marginTop: 14 }}>
          <button className="btn on primary" disabled={actions.create.isPending} onClick={create}>Criar meta</button>
        </div>
      </section>
      <PrintButton />
    </>
  )
}
