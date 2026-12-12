import { useState } from 'react'
import { PrintButton } from '../components/PrintButton'
import { CASH_KINDS, useBalances, type Env } from '../data/balances'
import { useInstallments } from '../data/cards'
import { usePendingDue } from '../data/transactions'
import { byDate, calendarGrid, projectCash, type DueItem } from '../lib/forecast'
import { formatBRL, sumBRL } from '../lib/money'
import { addMonths, dayMonth, fullDate, monthOf, monthYear, todayBR } from '../lib/period'

const HORIZON = 6
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

export function Calendario({ env }: { env: Env }) {
  const today = todayBR()
  const [month, setMonth] = useState(monthOf(today))
  const [pick, setPick] = useState<string | null>(null)
  const pending = usePendingDue(env)
  const inst = useInstallments(env)
  const balances = useBalances()

  if (pending.isPending || balances.isPending) return <section className="card mut" role="status">Carregando…</section>
  if (pending.isError || balances.isError) return <section className="card err" role="alert">Não consegui carregar. {((pending.error ?? balances.error) as Error).message}</section>

  const items: DueItem[] = [
    ...pending.data.map((t): DueItem => ({ id: t.id, date: t.due_on ?? t.occurred_on, kind: t.kind as 'receita' | 'despesa', amount: t.amount, label: t.description, source: 'lancamento' })),
    ...(inst.data ?? []).filter((i) => !i.payment_transaction_id).map((i): DueItem => ({
      id: i.id, date: i.due_on, kind: 'despesa', amount: i.amount, label: `${i.description} (${i.number}/${i.total_count}) · ${i.account_name}`, source: 'parcela',
    })),
  ]
  const start = sumBRL(balances.data.filter((b) => b.environment === env && CASH_KINDS.includes(b.kind)).map((b) => b.balance))
  const proj = projectCash(start, items, today, HORIZON)
  const days = byDate(items)
  const grid = calendarGrid(month)
  const picked = pick ? days.get(pick) ?? [] : []
  const monthItems = items.filter((i) => monthOf(i.date) === month)
  const out = sumBRL(monthItems.filter((i) => i.kind === 'despesa').map((i) => i.amount))
  const inn = sumBRL(monthItems.filter((i) => i.kind === 'receita').map((i) => i.amount))
  const worst = Math.min(...proj.months.map((m) => m.end))

  return (
    <>
      <section className="hero">
        <div style={{ color: '#F4F4F5' }}>Saldo confirmado hoje</div>
        <div className="val" style={{ fontFamily: 'Sora, sans-serif', fontSize: 32, fontWeight: 700 }}>{formatBRL(start)}</div>
        <div style={{ color: '#F4F4F5' }}>
          Previsto para o fim de {monthYear(proj.months[proj.months.length - 1].month)}: <strong>{formatBRL(proj.months[proj.months.length - 1].end)}</strong>
        </div>
        <div style={{ fontSize: 12, opacity: 0.85, marginTop: 6 }}>O saldo confirmado conta só o que já foi pago ou recebido. O previsto soma lançamentos pendentes e parcelas em aberto; é uma estimativa, não inclui gastos que você ainda não lançou.</div>
      </section>

      {worst < 0 && <div className="warn" role="alert">Atenção: pela previsão, o saldo fica negativo em algum mês. O menor saldo previsto é {formatBRL(worst)}.</div>}
      {(proj.overdueIn > 0 || proj.overdueOut > 0) && (
        <div className="warn" role="note">
          Atrasados e ainda pendentes: {proj.overdueOut > 0 && <>a pagar {formatBRL(proj.overdueOut)}</>}{proj.overdueOut > 0 && proj.overdueIn > 0 && ' · '}{proj.overdueIn > 0 && <>a receber {formatBRL(proj.overdueIn)}</>}. Eles entram na previsão do primeiro mês.
        </div>
      )}

      <section className="card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>{monthYear(month)}</h2>
          <div className="chips">
            <button className="btn" aria-label="Mês anterior" onClick={() => { setMonth(addMonths(month, -1)); setPick(null) }}>‹</button>
            <button className="btn" onClick={() => { setMonth(monthOf(today)); setPick(null) }}>Hoje</button>
            <button className="btn" aria-label="Próximo mês" onClick={() => { setMonth(addMonths(month, 1)); setPick(null) }}>›</button>
          </div>
        </div>
        <div className="mut" style={{ margin: '6px 0 12px' }}>A pagar no mês: <strong style={{ color: 'var(--down)' }}>{formatBRL(out)}</strong> · A receber: <strong style={{ color: 'var(--up)' }}>{formatBRL(inn)}</strong></div>
        <div className="cal" aria-hidden="true" style={{ marginBottom: 4 }}>{WEEK.map((d, i) => <div key={i} className="mut" style={{ fontSize: 12 }}>{d}</div>)}</div>
        <div className="cal">
          {grid.flat().map((d, i) => {
            if (!d) return <div key={i} className="blank day" />
            const list = days.get(d) ?? []
            const pay = list.some((x) => x.kind === 'despesa'), get = list.some((x) => x.kind === 'receita')
            const late = d < today && list.length > 0
            return (
              <button key={d} className="day" aria-pressed={pick === d} aria-label={`${fullDate(d)}${list.length ? `, ${list.length} ${list.length === 1 ? 'vencimento' : 'vencimentos'}` : ''}`}
                style={{ borderColor: pick === d ? 'var(--acc)' : d === today ? 'var(--line)' : undefined, outline: d === today ? '2px solid var(--c1)' : undefined, outlineOffset: -2 }}
                onClick={() => setPick(pick === d ? null : d)}>
                <div>{+d.slice(8)}</div>
                <div style={{ fontSize: 10, height: 12, lineHeight: '12px', color: late ? 'var(--down)' : undefined }}>
                  {pay && <span style={{ color: 'var(--down)' }}>●</span>}{get && <span style={{ color: 'var(--up)' }}>●</span>}
                </div>
              </button>
            )
          })}
        </div>
        <div className="mut" style={{ fontSize: 12, marginTop: 8 }}><span style={{ color: 'var(--down)' }}>●</span> a pagar · <span style={{ color: 'var(--up)' }}>●</span> a receber · contorno rosa = hoje</div>
        {pick && (
          <div style={{ marginTop: 12 }} role="status">
            <strong>{fullDate(pick)}</strong>
            {picked.length === 0 && <div className="mut">Nada previsto neste dia.</div>}
            {picked.map((x) => (
              <div className="row" key={x.id} style={{ fontSize: 13 }}>
                <span>{x.label}{x.source === 'parcela' ? '' : ' · pendente'}{pick < today ? ' · atrasado' : ''}</span>
                <strong style={{ color: x.kind === 'despesa' ? 'var(--down)' : 'var(--up)' }}>{x.kind === 'despesa' ? '−' : '+'} {formatBRL(x.amount)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card" style={{ padding: '6px 20px' }}>
        <h2>Projeção dos próximos {HORIZON} meses</h2>
        {proj.months.map((m) => (
          <div className="row" key={m.month}>
            <div>
              {monthYear(m.month)}
              <div className="mut" style={{ fontSize: 12 }}>entra {formatBRL(m.income)} · sai {formatBRL(m.expense)}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong style={{ color: m.end < 0 ? 'var(--down)' : undefined }}>{formatBRL(m.end)}</strong>
              <div className="mut" style={{ fontSize: 12 }}>saldo previsto</div>
            </div>
          </div>
        ))}
        <div className="mut" style={{ fontSize: 12, margin: '8px 0' }}>Conta: saldo confirmado hoje + a receber − a pagar, mês a mês. Só entram lançamentos pendentes com vencimento e parcelas não pagas ({dayMonth(today)} em diante). Não prevê gastos futuros que ainda não foram lançados.</div>
      </section>
      <PrintButton />
    </>
  )
}
