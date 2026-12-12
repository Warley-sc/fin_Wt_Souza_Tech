import { usePeriod } from '../data/PeriodContext'
import { useReport } from '../data/transactions'
import { categoryTotals, totalsFor, type ReportRow } from '../lib/report'
import { savingsRate } from '../lib/forecast'
import { formatBRL } from '../lib/money'

const pct = (n: number | null) => (n === null ? '—' : `${n.toFixed(1).replace('.', ',')}%`)

function Column({ title, tone, rows, months }: { title: string; tone: string; rows: ReportRow[]; months: string[] }) {
  const t = totalsFor(rows, months)
  const cats = categoryTotals(rows, months).slice(0, 5)
  return (
    <div className="card half" style={{ borderTop: `3px solid ${tone}` }}>
      <h2 style={{ marginTop: 0 }}>{title}</h2>
      <div className="row"><span>Receitas</span><strong style={{ color: 'var(--up)' }}>{formatBRL(t.income)}</strong></div>
      <div className="row"><span>Despesas</span><strong style={{ color: 'var(--down)' }}>{formatBRL(t.expense)}</strong></div>
      <div className="row"><span>Sobrou</span><strong>{formatBRL(t.result)}</strong></div>
      <div className="row"><span>Taxa de poupança</span><strong>{pct(savingsRate(t.income, t.expense))}</strong></div>
      <div className="row"><span className="mut">Ainda a receber</span><span>{formatBRL(t.pendingIncome)}</span></div>
      <div className="row"><span className="mut">Ainda a pagar</span><span>{formatBRL(t.pendingExpense)}</span></div>
      <div className="mut" style={{ margin: '12px 0 4px', fontSize: 12 }}>Maiores despesas</div>
      {cats.length === 0 && <div className="mut" style={{ fontSize: 13 }}>Sem despesas no período.</div>}
      {cats.map((c) => (
        <div className="row" key={c.id} style={{ fontSize: 13 }}><span>{c.name}</span><span>{formatBRL(c.total)}</span></div>
      ))}
    </div>
  )
}

export function Comparar() {
  const { period } = usePeriod()
  const report = useReport(null, period.months[0], period.to)
  if (report.isPending) return <section className="card mut" role="status">Carregando…</section>
  if (report.isError) return <section className="card err" role="alert">Não consegui carregar. {(report.error as Error).message}</section>
  const rows = report.data
  const pf = rows.filter((r) => r.environment === 'PF')
  const pj = rows.filter((r) => r.environment === 'PJ')
  const all = totalsFor(rows, period.months)
  return (
    <>
      <div className="mut">{period.label}. Totais incluem o que está pendente no período; o previsto aparece separado em cada coluna. Transferências entre PF e CNPJ não contam como receita nem despesa.</div>
      <div className="cols">
        <Column title="Pessoa Física" tone="var(--c1)" rows={pf} months={period.months} />
        <Column title="Pessoa Jurídica" tone="var(--c2)" rows={pj} months={period.months} />
      </div>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Juntos</h2>
        <div className="row"><span>Receitas</span><strong>{formatBRL(all.income)}</strong></div>
        <div className="row"><span>Despesas</span><strong>{formatBRL(all.expense)}</strong></div>
        <div className="row"><span>Sobrou</span><strong>{formatBRL(all.result)}</strong></div>
        <div className="row"><span>Taxa de poupança</span><strong>{pct(savingsRate(all.income, all.expense))}</strong></div>
      </section>
      <div className="chips noprint">
        <button className="btn on primary" onClick={() => window.print()}>Imprimir ou salvar em PDF</button>
      </div>
      <div className="mut noprint" style={{ fontSize: 12 }}>Na janela que abrir, escolha “Salvar como PDF” como destino.</div>
    </>
  )
}
