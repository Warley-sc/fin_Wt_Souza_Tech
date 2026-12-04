import { useState } from 'react'
import { TxRow } from '../components/TxRow'
import type { Env } from '../data/balances'
import { fetchAllTransactions, useReport, useTransactions, useTxActions, type Tx } from '../data/transactions'
import { downloadCsv, toCsv } from '../lib/csv'
import { byDay, calendarCells, dayTitle, rangeFor, shift, sums, type View } from '../lib/history'
import { formatBRL } from '../lib/money'
import { monthLong, monthShort, monthsBetween, todayBR } from '../lib/period'
import { monthlySeries } from '../lib/report'
import { TransactionForm, type FormState } from './TransactionForm'

const VIEWS: Array<[View, string]> = [['semana', 'Semana'], ['mes', 'Mês'], ['ano', 'Ano'], ['calendario', 'Calendário']]

export function Historico({ env }: { env: Env | null }) {
  const today = todayBR()
  const [view, setView] = useState<View>('mes')
  const [anchor, setAnchor] = useState(today)
  const [day, setDay] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [wipe, setWipe] = useState(false)
  const [word, setWord] = useState('')
  const [exporting, setExporting] = useState(false)
  const actions = useTxActions()

  const range = rangeFor(view, anchor)
  const isYear = view === 'ano'
  const list = useTransactions(env, range.from, range.to, !isYear)
  const report = useReport(env, range.from, range.to, isYear)
  const rows = list.data ?? []
  const months = monthsBetween(range.from, range.to)

  const go = (v: View) => { setView(v); setDay(null); setOpen(null); setWipe(false) }
  const move = (dir: 1 | -1) => { setAnchor(shift(view, anchor, dir)); setDay(null); setOpen(null); setWipe(false) }

  if (form) {
    return (
      <TransactionForm key={form.id ?? form.group ?? 'novo'} initial={form} onCancel={() => setForm(null)}
        onDone={(m) => { setForm(null); setOk(m); setError('') }} />
    )
  }

  const totals = isYear
    ? (() => {
        const s = monthlySeries(report.data ?? [], months)
        const income = s.reduce((a, r) => a + Math.round(r.income * 100), 0) / 100
        const expense = s.reduce((a, r) => a + Math.round(r.expense * 100), 0) / 100
        return { income, expense, result: Math.round((income - expense) * 100) / 100 }
      })()
    : sums(rows)
  const loading = isYear ? report.isPending : list.isPending
  const failed = isYear ? report.error : list.error

  const exportCsv = async () => {
    setExporting(true)
    setError('')
    setOk('')
    try {
      const all = await fetchAllTransactions(env, range.from, range.to)
      if (!all.length) setError('Não há lançamentos neste período para exportar.')
      else {
        downloadCsv(`wt-financas-${env ?? 'geral'}-${range.from}-a-${range.to}.csv`, toCsv(all))
        setOk(`Arquivo gerado com ${all.length} lançamento${all.length > 1 ? 's' : ''}.`)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const wipeAll = async () => {
    setError('')
    try {
      await actions.removeMany.mutateAsync(rows.map((t) => t.id))
      setOk(`${rows.length} lançamento${rows.length > 1 ? 's apagados' : ' apagado'}.`)
      setWipe(false)
      setWord('')
      setOpen(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const result = (m: string, e: string) => { setOk(m); setError(e); if (m) setOpen(null) }
  const renderRows = (items: Tx[]) =>
    items.map((t) => (
      <TxRow key={t.id} t={t} open={open === t.id} showEnv={env === null} onToggle={() => setOpen(open === t.id ? null : t.id)}
        onEdit={(f) => { setOk(''); setForm(f) }} onResult={result} />
    ))

  const grouped = byDay(rows)
  const dayRows = day ? (grouped.get(day) ?? []) : []
  const hasTransfer = rows.some((t) => t.kind === 'transferencia')

  return (
    <>
      <div className="chips" role="tablist" aria-label="Forma de ver o histórico">
        {VIEWS.map(([id, name]) => (
          <button key={id} role="tab" aria-selected={view === id} className={`btn${view === id ? ' on' : ''}`} onClick={() => go(id)}>{name}</button>
        ))}
      </div>

      <section className="hero">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="btn" aria-label="Período anterior" onClick={() => move(-1)}>‹</button>
          <strong style={{ flex: 1, textAlign: 'center' }}>{range.label}</strong>
          <button className="btn" aria-label="Próximo período" onClick={() => move(1)}>›</button>
        </div>
        <div className="grid" style={{ marginTop: 16, gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 12 }}>
          <div>Receitas<div className="big" style={{ fontSize: 18 }}>{formatBRL(totals.income)}</div></div>
          <div>Despesas<div className="big" style={{ fontSize: 18 }}>{formatBRL(totals.expense)}</div></div>
          <div>Resultado<div className="big" style={{ fontSize: 18 }}>{formatBRL(totals.result)}</div></div>
        </div>
        <div style={{ fontSize: 12, opacity: 0.8, marginTop: 8 }}>Inclui pendentes. Transferências não entram.</div>
      </section>

      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>

      {loading && <div className="mut" role="status">Carregando…</div>}
      {failed && <div className="err" role="alert">Não consegui carregar o histórico. {(failed as Error).message}</div>}

      {isYear && report.data && (
        <section className="card" style={{ padding: '6px 20px' }}>
          {months.map((m) => {
            const s = monthlySeries(report.data, [m])[0]
            return (
              <button key={m} className="hit row" style={{ width: '100%', textAlign: 'left' }} aria-label={`Abrir ${monthLong(m)}`}
                onClick={() => { setAnchor(m); go('mes') }}>
                <span style={{ flex: 1 }}>{monthShort(m)} · {monthLong(m)}</span>
                <span className="mut">{formatBRL(s.income)} / {formatBRL(s.expense)}</span>
              </button>
            )
          })}
        </section>
      )}

      {view === 'calendario' && list.data && (
        <section className="card">
          <div className="cal mut" aria-hidden="true">{['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <div key={i}>{d}</div>)}</div>
          <div className="cal" style={{ marginTop: 6 }}>
            {calendarCells(anchor).map((d, i) =>
              d ? (
                <button key={d} className={`day${grouped.has(d) ? ' in' : ''}${day === d ? ' edge' : ''}`} aria-pressed={day === d}
                  aria-label={`${dayTitle(d)}${grouped.has(d) ? `, ${grouped.get(d)!.length} lançamento(s)` : ''}`} onClick={() => setDay(day === d ? null : d)}>
                  {Number(d.slice(8))}
                </button>
              ) : <div key={`b${i}`} />,
            )}
          </div>
        </section>
      )}

      {view === 'calendario' && day && (
        <section className="card" style={{ padding: '6px 20px' }}>
          <h2 style={{ fontSize: 15 }}>{dayTitle(day)}</h2>
          {dayRows.length === 0 ? <div className="row">Nenhum lançamento neste dia.</div> : renderRows(dayRows)}
        </section>
      )}

      {(view === 'semana' || view === 'mes') && list.data && (
        <section className="card" style={{ padding: '6px 20px' }}>
          {rows.length === 0 && <div className="row">Nenhum lançamento neste período.</div>}
          {[...grouped.keys()].map((d) => (
            <div key={d}>
              <div className="mut" style={{ fontSize: 12, padding: '10px 0 0', textTransform: 'capitalize' }}>{dayTitle(d)}</div>
              {renderRows(grouped.get(d)!)}
            </div>
          ))}
        </section>
      )}
      {list.data && list.data.length >= 1000 && <div className="mut">Mostrando 1.000 lançamentos. Escolha um período menor para ver os demais. A exportação traz todos.</div>}

      <section className="chips">
        <button className="btn" disabled={exporting} onClick={exportCsv}>{exporting ? 'Gerando…' : 'Exportar CSV deste período'}</button>
        {!isYear && rows.length > 0 && view !== 'calendario' && (
          <button className="btn" style={{ color: 'var(--down)', borderColor: 'var(--down)' }} onClick={() => { setWipe(!wipe); setWord('') }}>
            Apagar todos deste período
          </button>
        )}
      </section>

      {wipe && (
        <section className="card warn" role="alertdialog" aria-label="Confirmar exclusão">
          <strong>Apagar {rows.length} lançamento{rows.length > 1 ? 's' : ''} de {range.label}?</strong>
          <div className="mut" style={{ margin: '6px 0 10px' }}>
            Isso não tem volta. Os comprovantes desses lançamentos também são apagados.
            {hasTransfer && ' Transferências são apagadas dos dois lados, mesmo que o outro lado esteja fora do período.'}
          </div>
          <label>
            Digite APAGAR para confirmar
            <input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
          </label>
          <div className="chips" style={{ marginTop: 10 }}>
            <button className="btn" disabled={word.trim().toUpperCase() !== 'APAGAR' || actions.removeMany.isPending}
              style={{ color: 'var(--down)', borderColor: 'var(--down)' }} onClick={wipeAll}>
              {actions.removeMany.isPending ? 'Apagando…' : 'Apagar definitivamente'}
            </button>
            <button className="btn" onClick={() => { setWipe(false); setWord('') }}>Cancelar</button>
          </div>
        </section>
      )}
    </>
  )
}
