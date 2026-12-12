import { useState } from 'react'
import { useApp } from '../data/AppData'
import { CASH_KINDS, DEBT_KINDS, useBalances, type Env } from '../data/balances'
import { usePositions } from '../data/investments'
import { useAssets } from '../data/assets'
import { assetTotals } from '../lib/assets'
import { useDailyRecurrences } from '../data/recurrences'
import { useDailySnapshot, useSnapshots } from '../data/snapshots'
import { NetWorthChart } from '../components/NetWorthChart'
import { netWorthSeries } from '../lib/networth'
import { totals as investTotals } from '../lib/invest'
import { usePeriod } from '../data/PeriodContext'
import { useReport, useUpcoming } from '../data/transactions'
import { formatBRL, sumBRL } from '../lib/money'
import { dayMonth, lastMonths, monthEnd, monthLong, monthShort } from '../lib/period'
import { categoryTotals, monthlySeries, totalsFor } from '../lib/report'

const PALETTE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)']

function conic(items: Array<[number, string]>): string {
  const total = items.reduce((a, i) => a + i[0], 0)
  if (!total) return 'var(--card2)'
  let at = 0
  return (
    'conic-gradient(' +
    items
      .map(([value, color]) => {
        const from = at
        at += (value / total) * 100
        return `${color} ${from}% ${at}%`
      })
      .join(',') +
    ')'
  )
}

const pct = (v: number) => v.toFixed(1).replace('.', ',') + '%'

export function Painel({ env }: { env: Env | null }) {
  const { look } = useApp()
  const { period, today } = usePeriod()
  const six = lastMonths(today, 6)
  const first = [six[0], period.months[0]].sort()[0]
  const last = [six[5], period.months[period.months.length - 1]].sort().slice(-1)[0]
  const report = useReport(env, first, monthEnd(last))
  const balances = useBalances()
  const upcoming = useUpcoming(env)
  const positions = usePositions(env) // se o SQL de investimentos ainda não rodou, o painel segue sem eles
  const snaps = useSnapshots()
  const assets = useAssets(env) // sem o SQL de bens, o painel segue sem eles
  useDailyRecurrences(!balances.isPending)
  useDailySnapshot(!balances.isPending && !positions.isPending)
  const [pickMonth, setPickMonth] = useState<string | null>(null)
  const [pickCat, setPickCat] = useState('')

  if (report.isPending || balances.isPending) return <section className="card mut" role="status">Carregando…</section>
  if (report.isError || balances.isError)
    return <section className="card err" role="alert">Não consegui carregar o painel. {((report.error ?? balances.error) as Error).message}</section>

  const rows = report.data
  const mine = balances.data.filter((b) => !env || b.environment === env)
  const bal = sumBRL(mine.filter((b) => CASH_KINDS.includes(b.kind)).map((b) => b.balance))
  const invested = positions.data ? investTotals(positions.data).market : 0
  const debt = -sumBRL(mine.filter((b) => DEBT_KINDS.includes(b.kind)).map((b) => b.balance))
  const totals = totalsFor(rows, period.months)
  const series = monthlySeries(rows, six)
  const max = Math.max(...series.flatMap((s) => [s.income, s.expense]), 1)

  const all = categoryTotals(rows, period.months)
  const cats =
    all.length > 6
      ? [...all.slice(0, 5), { id: 'outras', name: 'Outras categorias', total: sumBRL(all.slice(5).map((c) => c.total)) }]
      : all
  const spent = cats.reduce((a, c) => a + c.total, 0)
  const picked = cats.find((c) => c.id === pickCat)
  const colorOf = (i: number) => PALETTE[i % PALETTE.length]
  const when = period.months.length === 1 ? `em ${monthLong(period.months[0]).toLowerCase()}` : 'no período'

  const donutClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - box.left - box.width / 2
    const y = e.clientY - box.top - box.height / 2
    const far = Math.sqrt(x * x + y * y) / (box.width / 2)
    if (far < 0.66) return setPickCat('')
    if (far > 1 || !spent) return
    const at = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1
    let sofar = 0
    const hit = cats.find((c) => ((sofar += c.total / spent), at < sofar))
    if (hit) setPickCat(pickCat === hit.id ? '' : hit.id)
  }

  const kpis: Array<[string, number, string]> = [
    ['Receitas', totals.income, 'var(--up)'],
    ['Despesas', totals.expense, 'var(--down)'],
    [totals.result >= 0 ? 'Sobrou no período' : 'Faltou no período', Math.abs(totals.result), 'var(--c2)'],
    ['Saldo em contas hoje', bal, 'var(--c1)'],
  ]
  const pf = sumBRL(balances.data.filter((b) => b.environment === 'PF' && CASH_KINDS.includes(b.kind)).map((b) => b.balance))
  const pj = sumBRL(balances.data.filter((b) => b.environment === 'PJ' && CASH_KINDS.includes(b.kind)).map((b) => b.balance))

  return (
    <>
      <section className="hero">
        <div style={{ color: '#F4F4F5' }}>Saldo nas contas hoje</div>
        <div className="val" style={{ fontFamily: 'Sora, sans-serif', fontSize: 36, fontWeight: 700 }}>
          {formatBRL(bal)}
        </div>
        <div style={{ color: '#F4F4F5' }}>
          Conta só o que já foi pago ou recebido.
        </div>
        {debt > 0 && (
          <div style={{ color: '#F4F4F5', marginTop: 8 }}>
            Falta pagar em cartões e parcelas: <strong className="val">{formatBRL(debt)}</strong>
          </div>
        )}
        {(invested > 0 || debt > 0) && (
          <div style={{ color: '#F4F4F5', marginTop: 8 }}>
            Patrimônio líquido: <strong className="val">{formatBRL(sumBRL([bal, invested, -debt]))}</strong>
            <span style={{ opacity: 0.8, fontSize: 12 }}> · contas {formatBRL(bal)} + investimentos {formatBRL(invested)} − dívidas {formatBRL(debt)}</span>
          </div>
        )}
        {assets.data && assetTotals(assets.data).count > 0 && (
          <div style={{ color: '#F4F4F5', marginTop: 8 }}>
            Bens (revenda estimada): <strong className="val">{formatBRL(assetTotals(assets.data).resale)}</strong>
            <span style={{ opacity: 0.8, fontSize: 12 }}> · fora do patrimônio líquido</span>
          </div>
        )}
      </section>

      {snaps.data && (
        <section className="card">
          <h2>Evolução do patrimônio</h2>
          <NetWorthChart points={netWorthSeries(snaps.data, env)} />
        </section>
      )}

      {env === null && (
        <section className="grid">
          <div className="card" style={{ borderTop: '3px solid var(--c1)' }}>
            <div className="mut">Pessoa Física</div>
            <div className="big">{formatBRL(pf)}</div>
          </div>
          <div className="card" style={{ borderTop: '3px solid var(--c2)' }}>
            <div className="mut">Pessoa Jurídica</div>
            <div className="big">{formatBRL(pj)}</div>
          </div>
        </section>
      )}

      <div className="mut">{period.text}</div>
      <section className="grid">
        {kpis.map(([label, value, color]) => (
          <div className="card" key={label} style={{ borderTop: `3px solid ${color}` }}>
            <div className="mut">{label}</div>
            <div className="big">{formatBRL(value)}</div>
          </div>
        ))}
      </section>

      <section className="two">
        <div className="card">
          <h2>Receitas x despesas</h2>
          <div className="mut">
            <span style={{ color: 'var(--up)' }}>●</span> Receitas &nbsp; <span style={{ color: 'var(--down)' }}>●</span> Despesas
          </div>
          <div style={{ display: 'flex', gap: 8, height: 200, marginTop: 14, alignItems: 'flex-end' }}>
            {series.map((s) => {
              const inRange = period.months.includes(s.month)
              return (
                <button
                  key={s.month}
                  className="hit"
                  aria-label={`${monthLong(s.month)}: receitas ${formatBRL(s.income)}, despesas ${formatBRL(s.expense)}`}
                  aria-pressed={pickMonth === s.month}
                  onClick={() => setPickMonth(pickMonth === s.month ? null : s.month)}
                  style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, opacity: inRange || pickMonth === s.month ? 1 : 0.35 }}
                >
                  <span style={{ display: 'flex', gap: 4, height: 170, alignItems: 'flex-end', justifyContent: 'center', width: '100%' }}>
                    <span style={{ width: '38%', maxWidth: 18, height: `${(s.income / max) * 100}%`, minHeight: s.income ? 3 : 0, background: 'var(--up)', borderRadius: '6px 6px 2px 2px' }} />
                    <span style={{ width: '38%', maxWidth: 18, height: `${(s.expense / max) * 100}%`, minHeight: s.expense ? 3 : 0, background: 'var(--down)', borderRadius: '6px 6px 2px 2px' }} />
                  </span>
                  <span className="mut">{monthShort(s.month)}</span>
                </button>
              )
            })}
          </div>
          <div className="tip" role="status">
            {pickMonth
              ? (() => {
                  const s = series.find((x) => x.month === pickMonth)!
                  return `Em ${monthLong(pickMonth).toLowerCase()} você recebeu ${formatBRL(s.income)} e gastou ${formatBRL(s.expense)}. ${s.income >= s.expense ? 'Sobraram' : 'Faltaram'} ${formatBRL(Math.abs(s.income - s.expense))}.`
                })()
              : 'Toque em um mês para ver os valores.'}
          </div>
        </div>

        <div className="card">
          <h2>Para onde foi o dinheiro</h2>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <div
              onClick={donutClick}
              role="img"
              aria-label="Gráfico de despesas por categoria"
              style={{
                width: 210, height: 210, borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: conic(cats.map((c, i) => [c.total, !picked || picked.id === c.id ? colorOf(i) : `color-mix(in srgb, ${colorOf(i)} 22%, transparent)`])),
              }}
            >
              <div style={{ width: 140, height: 140, borderRadius: '50%', background: 'var(--card)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', cursor: 'default' }}>
                <span className="mut" style={{ fontSize: 12 }}>{picked ? picked.name : 'Total gasto'}</span>
                <strong>{formatBRL(picked ? picked.total : spent)}</strong>
                <span className="mut" style={{ fontSize: 12 }}>{picked ? pct((picked.total / spent) * 100) : ''}</span>
              </div>
            </div>
          </div>
          <div className="tip" role="status">
            {picked
              ? `Você gastou ${formatBRL(picked.total)} em ${picked.name} ${when}, ${pct((picked.total / spent) * 100)} das suas despesas.`
              : cats.length
                ? 'Toque em uma fatia ou categoria para ver quanto gastou.'
                : 'Nenhuma despesa neste período.'}
          </div>
          {cats.map((c, i) => (
            <button
              key={c.id}
              className="hit"
              aria-pressed={picked?.id === c.id}
              onClick={() => setPickCat(picked?.id === c.id ? '' : c.id)}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 8, width: '100%', minHeight: 40, alignItems: 'center', padding: '0 8px', marginTop: 4, background: picked?.id === c.id ? 'var(--card2)' : undefined }}
            >
              <span><span style={{ color: colorOf(i) }}>●</span> {c.name}</span>
              <strong>{formatBRL(c.total)}</strong>
            </button>
          ))}
        </div>
      </section>

      {look.alerts && (
        <section className="card">
          <h2>Próximos vencimentos</h2>
          {upcoming.isPending && <div className="mut">Carregando…</div>}
          {upcoming.isError && <div className="err" role="alert">Não consegui carregar os vencimentos.</div>}
          {upcoming.data?.length === 0 && <div className="mut">Nada pendente. Lançamentos como "Pendente" aparecem aqui.</div>}
          {upcoming.data?.map((t) => {
            const date = t.due_on ?? t.occurred_on
            const late = date < today
            return (
              <div className="row" key={t.id}>
                <span>
                  {dayMonth(date)} · {t.description}
                  {late && <span className="pill err" style={{ marginLeft: 8 }}>Vencida</span>}
                  {env === null && <span className="pill" style={{ marginLeft: 8 }}>{t.environment}</span>}
                </span>
                <strong style={{ color: t.kind === 'receita' ? 'var(--up)' : 'var(--down)' }}>
                  {t.kind === 'receita' ? '+ ' : ''}{formatBRL(t.amount)}
                </strong>
              </div>
            )
          })}
        </section>
      )}
    </>
  )
}
