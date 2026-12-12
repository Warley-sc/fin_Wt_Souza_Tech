import { useState } from 'react'
import { Drop } from '../components/Drop'
import { CASH_KINDS, useBalances, type Env } from '../data/balances'
import { useDistributions, useInvestActions, useOps, usePositions } from '../data/investments'
import { formatBRL } from '../lib/money'
import { fullDate, todayBR } from '../lib/period'
import { allocation, dividendYield12m, FIXED_KINDS, simulateContribution, fmtPrice, fmtQty, KIND_LABEL, KIND_SHORT, parseDecimal, totals, type Position, type SecurityKind } from '../lib/invest'

const COLORS = ['var(--c1)', 'var(--c2)', 'var(--up)', '#f59e0b', '#38bdf8', '#a78bfa', '#94a3b8']
const pctText = (n: number | null) => (n === null ? '' : `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1).replace('.', ',')}%`)
const signed = (n: number) => `${n > 0 ? '+ ' : ''}${formatBRL(n)}`

function Ops({ id, onUndo, undoing }: { id: string; onUndo: (tx: string) => void; undoing: boolean }) {
  const ops = useOps(id)
  const [confirm, setConfirm] = useState(false)
  if (ops.isPending) return <div className="mut">Carregando…</div>
  if (!ops.data?.length) return <div className="mut">Nenhuma operação.</div>
  return (
    <div style={{ marginTop: 8 }}>
      {ops.data.map((o, i) => (
        <div key={o.id} style={{ display: 'flex', gap: 10, fontSize: 13, flexWrap: 'wrap' }}>
          <span style={{ flex: 1 }}>{fullDate(o.occurred_on)} · {o.kind === 'compra' ? 'Compra' : 'Venda'} de {fmtQty(o.quantity)} a {fmtPrice(o.unit_price)}{o.fees > 0 ? ` (taxas ${formatBRL(o.fees)})` : ''}</span>
          {i === 0 && (
            <button className="btn link" disabled={undoing} style={confirm ? { color: 'var(--down)' } : undefined}
              onClick={() => (confirm ? onUndo(o.transaction_id) : setConfirm(true))}>{confirm ? 'Confirmar: desfazer' : 'Desfazer esta'}</button>
          )}
        </div>
      ))}
      <div className="mut" style={{ fontSize: 12, marginTop: 4 }}>Só a operação mais recente pode ser desfeita, para o preço médio continuar certo.</div>
    </div>
  )
}

export function Investimentos({ env }: { env: Env }) {
  const positions = usePositions(env)
  const balances = useBalances()
  const actions = useInvestActions()
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [panel, setPanel] = useState<{ id: string; mode: 'compra' | 'venda' | 'cotacao' | 'rendimento' } | null>(null)
  // formulário de operação / cotação
  const [qty, setQty] = useState('')
  const [price, setPrice] = useState('')
  const [fees, setFees] = useState('')
  const [date, setDate] = useState(todayBR())
  const [cash, setCash] = useState('')
  // cadastros
  const [instName, setInstName] = useState('')
  const [name, setName] = useState('')
  const [ticker, setTicker] = useState('')
  const [kind, setKind] = useState<SecurityKind>('acao')
  const [inst, setInst] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [received, setReceived] = useState(true)
  // simulador
  const [simId, setSimId] = useState('')
  const [simBudget, setSimBudget] = useState('')
  const [simPrice, setSimPrice] = useState('')
  const dists = useDistributions(env)

  const institutions = (balances.data ?? []).filter((a) => a.environment === env && a.kind === 'investimento')
  const cashAccounts = (balances.data ?? []).filter((a) => a.environment === env && CASH_KINDS.includes(a.kind))
  const cashId = cashAccounts.find((a) => a.account_id === cash)?.account_id ?? cashAccounts[0]?.account_id ?? ''
  const instId = institutions.find((a) => a.account_id === inst)?.account_id ?? institutions[0]?.account_id ?? ''
  const list = positions.data ?? []
  const held = list.filter((p) => p.quantity > 0)
  const others = list.filter((p) => p.quantity === 0)
  const sum = totals(list)
  const alloc = allocation(list)
  const loading = positions.isPending || balances.isPending
  const failed = positions.error || balances.error

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setError(''); setOk('')
    try { await fn(); setOk(msg); return true } catch (e) { setError((e as Error).message); return false }
  }
  const openPanel = (p: Position, mode: 'compra' | 'venda' | 'cotacao' | 'rendimento') => {
    setPanel(panel?.id === p.id && panel.mode === mode ? null : { id: p.id, mode })
    setQty(''); setFees(''); setDate(todayBR()); setError(''); setOk(''); setReceived(true)
    setPrice(mode === 'cotacao' && p.last_price ? String(p.last_price).replace('.', ',') : '')
  }

  async function submitPanel(p: Position) {
    if (!panel) return
    const unit = panel.mode === 'rendimento' ? '1' : parseDecimal(price, 6)
    if (!unit) return setError(panel.mode === 'cotacao' ? 'Informe o preço atual, como 12,34.' : 'Informe o preço, como 12,34.')
    if (panel.mode === 'rendimento') {
      const per = parseDecimal(price, 6)
      if (!per) return setError('Informe o valor por cota, como 0,09.')
      const q = qty.trim() ? parseDecimal(qty, 8) : null
      if (qty.trim() && !q) return setError('Cotas inválidas. Deixe vazio para usar as que você tem hoje.')
      if (!cashId) return setError('Cadastre uma conta ou carteira antes.')
      if (await run(() => actions.saveDistribution.mutateAsync({ security_id: p.id, pay_date: date, per_share: per, quantity: q, cash_account_id: cashId, status: received ? 'pago' : 'pendente' }),
        received ? 'Rendimento lançado como receita.' : 'Rendimento anunciado: fica a receber até você marcar como recebido.')) setPanel(null)
      return
    }
    if (panel.mode === 'cotacao') {
      if (await run(() => actions.setQuote.mutateAsync({ environment: env, security_id: p.id, price: unit, quoted_on: date }), 'Cotação salva.')) setPanel(null)
      return
    }
    const q = parseDecimal(qty, 8)
    if (!q) return setError('Informe a quantidade (use vírgula para frações).')
    const f = fees.trim() ? parseDecimal(fees, 2) : '0'
    if (!f) return setError('Taxas inválidas. Use um valor como 4,90, ou deixe vazio.')
    if (!cashId) return setError('Cadastre uma conta ou carteira antes.')
    const done = await run(
      () => actions.saveOp.mutateAsync({ security_id: p.id, kind: panel.mode as 'compra' | 'venda', occurred_on: date, quantity: q, unit_price: unit, fees: f, cash_account_id: cashId }),
      panel.mode === 'compra' ? 'Compra registrada.' : 'Venda registrada.',
    )
    if (done) setPanel(null)
  }

  const preview = (p: Position) => {
    if (panel?.mode === 'rendimento') {
      const per = Number(parseDecimal(price, 6) ?? 0), q = qty.trim() ? Number(parseDecimal(qty, 8) ?? 0) : p.quantity
      if (!per || !q) return ''
      return `${fmtQty(q)} cotas × ${fmtPrice(per)} = ${formatBRL(Math.round(q * per * 100) / 100)} de receita (categoria Rendimentos). Não muda o custo do investimento.`
    }
    if (!panel || panel.mode === 'cotacao') return ''
    const q = Number(parseDecimal(qty, 8) ?? 0), u = Number(parseDecimal(price, 6) ?? 0), f = Number(parseDecimal(fees, 2) ?? 0)
    if (!q || !u) return ''
    const gross = Math.round(q * u * 100) / 100
    if (panel.mode === 'compra') return `Sai da conta ${formatBRL(gross + f)}. Isso não é despesa: vira investimento.${p.quantity > 0 ? '' : ''}`
    const net = gross - f, cost = Math.round(p.avg_price * q * 100) / 100, gain = Math.round((net - cost) * 100) / 100
    return `Entra na conta ${formatBRL(net)}. Custo da parte vendida: ${formatBRL(cost)}. ${gain >= 0 ? 'Lucro' : 'Prejuízo'} de ${formatBRL(Math.abs(gain))} (conta como ${gain >= 0 ? 'receita' : 'despesa'}).`
  }

  const today = todayBR()
  const dy = (p: Position) => {
    if (FIXED_KINDS.includes(p.kind) || !dists.data) return ''
    const r = dividendYield12m(dists.data, p.id, p.last_price, today)
    if (r.count === 0) return ''
    return r.pct === null ? `Rendimentos 12 meses: ${fmtPrice(r.perShare)} por cota (informe a cotação para ver o %)` : `Dividend yield 12 meses: ${r.pct.toFixed(1).replace('.', ',')}% (${fmtPrice(r.perShare)} por cota ÷ cotação ${fmtPrice(p.last_price ?? 0)})`
  }

  const row = (p: Position) => {
    const res = p.quantity > 0 ? p.market_value - p.cost : 0
    const resPct = p.cost > 0 && p.quantity > 0 ? (res / p.cost) * 100 : null
    const fixed = FIXED_KINDS.includes(p.kind)
    return (
      <div className="row" key={p.id} style={{ flexWrap: 'wrap', opacity: p.active ? 1 : 0.6 }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          {p.name}{p.ticker ? ` · ${p.ticker}` : ''}
          <div className="mut" style={{ fontSize: 12 }}>
            {KIND_LABEL[p.kind]} · {p.account_name}
            {p.quantity > 0 && !fixed ? ` · ${fmtQty(p.quantity)} cotas/unidades · preço médio ${fmtPrice(p.avg_price)}` : ''}
            {p.quantity > 0 && fixed ? ` · aplicado ${formatBRL(p.cost)}` : ''}
          </div>
          {p.quantity > 0 && dy(p) && <div className="mut" style={{ fontSize: 12 }}>{dy(p)}</div>}
          {p.quantity > 0 && (
            <div className="mut" style={{ fontSize: 12 }}>
              {p.has_quote ? `Cotação ${fmtPrice(p.last_price ?? 0)} em ${p.quoted_on ? fullDate(p.quoted_on) : ''}` : 'Sem cotação informada: vale o custo'}
            </div>
          )}
        </div>
        <div style={{ textAlign: 'right' }}>
          <strong>{formatBRL(p.market_value)}</strong>
          {p.quantity > 0 && <div style={{ fontSize: 12, color: res >= 0 ? 'var(--up)' : 'var(--down)' }}>{signed(res)} {pctText(resPct)}</div>}
        </div>
        <button className="btn" aria-label={`Operações de ${p.name}`} aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>⋯</button>
        {open === p.id && (
          <div style={{ flexBasis: '100%' }}>
            <div className="chips">
              <button className="btn" onClick={() => openPanel(p, 'compra')}>Comprar / aportar</button>
              {p.quantity > 0 && <button className="btn" onClick={() => openPanel(p, 'venda')}>Vender / resgatar</button>}
              {p.quantity > 0 && !fixed && <button className="btn" onClick={() => openPanel(p, 'rendimento')}>Lançar rendimento</button>}
              {p.quantity > 0 && <button className="btn" onClick={() => openPanel(p, 'cotacao')}>{fixed ? 'Atualizar valor atual' : 'Atualizar cotação'}</button>}
              <button className="btn" onClick={() => run(() => actions.setActive.mutateAsync({ id: p.id, active: !p.active }), p.active ? 'Ativo desativado.' : 'Ativo reativado.')}>{p.active ? 'Desativar' : 'Reativar'}</button>
            </div>
            {fixed && <div className="mut" style={{ fontSize: 12, marginTop: 6 }}>Renda fixa e Tesouro: lance quantidade 1 e preço = valor aplicado. Depois atualize o “valor atual” quando quiser ver o rendimento.</div>}
            {panel?.id === p.id && (
              <div className="card form" style={{ marginTop: 10 }}>
                <div className="two">
                  {panel.mode === 'rendimento' && (
                    <label>
                      Cotas que recebem (opcional)
                      <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" placeholder={`Vazio = ${fmtQty(p.quantity)} (as de hoje)`} autoFocus />
                    </label>
                  )}
                  {panel.mode !== 'cotacao' && panel.mode !== 'rendimento' && (
                    <label>
                      Quantidade
                      <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" placeholder={fixed ? '1' : '10'} autoFocus />
                    </label>
                  )}
                  <label>
                    {panel.mode === 'cotacao' ? (fixed ? 'Valor atual (R$)' : 'Preço atual (R$)') : panel.mode === 'rendimento' ? 'Valor por cota (R$)' : 'Preço por unidade (R$)'}
                    <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="12,34" autoFocus={panel.mode === 'cotacao'} />
                  </label>
                  {panel.mode === 'compra' || panel.mode === 'venda' ? (
                    <label>
                      Taxas (R$, opcional)
                      <input value={fees} onChange={(e) => setFees(e.target.value)} inputMode="decimal" placeholder="0,00" />
                    </label>
                  ) : null}
                  <label>
                    {panel.mode === 'rendimento' ? 'Data do pagamento' : 'Data'}
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                  </label>
                  {panel.mode !== 'cotacao' && (
                    <Drop label={panel.mode === 'compra' ? 'Sai de' : panel.mode === 'rendimento' ? 'Cai em' : 'Entra em'} value={cashId} options={cashAccounts.map((a): [string, string] => [a.account_id, a.name])} onPick={setCash} />
                  )}
                </div>
                {panel.mode === 'rendimento' && (
                  <div className="chips" style={{ marginTop: 8 }}>
                    <button className={`btn${received ? ' on' : ''}`} aria-pressed={received} onClick={() => setReceived(true)}>Já recebi</button>
                    <button className={`btn${!received ? ' on' : ''}`} aria-pressed={!received} onClick={() => setReceived(false)}>Anunciado (a receber)</button>
                  </div>
                )}
                {preview(p) && <div className="mut" role="status" style={{ margin: '8px 0' }}>{preview(p)}</div>}
                <div className="chips" style={{ marginTop: 10 }}>
                  <button className="btn on primary" disabled={actions.saveOp.isPending || actions.setQuote.isPending || actions.saveDistribution.isPending} onClick={() => submitPanel(p)}>
                    {panel.mode === 'cotacao' ? 'Salvar cotação' : panel.mode === 'rendimento' ? 'Lançar rendimento' : panel.mode === 'compra' ? 'Registrar compra' : 'Registrar venda'}
                  </button>
                  <button className="btn" onClick={() => setPanel(null)}>Cancelar</button>
                </div>
              </div>
            )}
            <Ops id={p.id} undoing={actions.undoOp.isPending} onUndo={(tx) => run(() => actions.undoOp.mutateAsync(tx), 'Operação desfeita.')} />
          </div>
        )}
      </div>
    )
  }

  const simList = list.filter((p) => p.active && !FIXED_KINDS.includes(p.kind))
  const simSec = simList.find((p) => p.id === simId) ?? simList[0]
  const simPriceNum = Number(parseDecimal(simPrice, 6) ?? simSec?.last_price ?? 0)
  const sim = simSec ? simulateContribution({
    budget: Number(parseDecimal(simBudget, 2) ?? 0), price: simPriceNum, heldQty: simSec.quantity, heldCost: simSec.cost, portfolioMarket: sum.market,
    perShare12m: dividendYield12m(dists.data ?? [], simSec.id, simSec.last_price, today).perShare,
  }) : null
  const simulator = simList.length > 0 && (
    <section className="card form">
      <h2>Simulador de aporte</h2>
      <div className="mut" style={{ marginBottom: 10 }}>Só uma conta: mostra o que acontece se você comprar. Não é recomendação, e preço mais baixo não quer dizer que vale comprar.</div>
      <div className="two">
        <Drop label="Ativo" value={simSec?.id ?? ''} options={simList.map((p): [string, string] => [p.id, p.ticker ?? p.name])} onPick={(v) => { setSimId(v); setSimPrice('') }} />
        <label>
          Verba (R$)
          <input value={simBudget} onChange={(e) => setSimBudget(e.target.value)} inputMode="decimal" placeholder="500,00" />
        </label>
        <label>
          Preço por cota (R$)
          <input value={simPrice} onChange={(e) => setSimPrice(e.target.value)} inputMode="decimal" placeholder={simSec?.last_price ? String(simSec.last_price).replace('.', ',') : '12,34'} />
        </label>
      </div>
      {sim && simSec && (
        <div role="status" style={{ marginTop: 10, fontSize: 14, lineHeight: 1.6 }}>
          Dá para comprar <strong>{fmtQty(sim.units)}</strong> {sim.units === 1 ? 'cota' : 'cotas'} (custo {formatBRL(sim.cost)}, sobra {formatBRL(sim.leftover)}).
          <br />Você passaria a ter {fmtQty(sim.newQty)} cotas, com preço médio de {formatBRL(Math.round(sim.newAvg * 100) / 100)} e valor estimado de {formatBRL(sim.newValue)}.
          {sim.concentration !== null && <><br />Esse ativo seria {sim.concentration.toFixed(1).replace('.', ',')}% dos seus investimentos.</>}
          {sim.monthlyIncome !== null && <><br />Se os rendimentos dos últimos 12 meses se repetissem: cerca de {formatBRL(sim.monthlyIncome)} por mês a mais (estimativa, sem garantia).</>}
          <div className="mut" style={{ fontSize: 12, marginTop: 4 }}>Cálculo: cotas = verba ÷ preço, só inteiras. Preço médio = (custo atual + custo novo) ÷ cotas. Taxas não entram.</div>
        </div>
      )}
    </section>
  )

  return (
    <>
      <section className="hero">
        <div style={{ color: '#F4F4F5' }}>Investimentos · valor estimado hoje</div>
        <div className="val" style={{ fontFamily: 'Sora, sans-serif', fontSize: 32, fontWeight: 700 }}>{formatBRL(sum.market)}</div>
        <div style={{ color: '#F4F4F5' }}>
          Custo {formatBRL(sum.cost)} · {sum.result >= 0 ? 'ganho' : 'perda'} de {formatBRL(Math.abs(sum.result))} {pctText(sum.pct)}
        </div>
        <div style={{ fontSize: 12, opacity: 0.8, marginTop: 6 }}>Estimativa: usa a cotação que você informou. Sem cotação, vale o custo.</div>
      </section>

      {alloc.length > 0 && (
        <section className="card">
          <h2>Distribuição por classe</h2>
          <div role="img" aria-label={alloc.map((a) => `${KIND_SHORT[a.kind]} ${a.pct.toFixed(0)}%`).join(', ')} style={{ display: 'flex', height: 14, borderRadius: 8, overflow: 'hidden', background: 'var(--card2)' }}>
            {alloc.map((a, i) => <div key={a.kind} style={{ width: `${a.pct}%`, background: COLORS[i % COLORS.length] }} />)}
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 13 }}>
            {alloc.map((a, i) => <span key={a.kind}><span style={{ color: COLORS[i % COLORS.length] }}>●</span> {KIND_SHORT[a.kind]} {a.pct.toFixed(0)}% · {formatBRL(a.value)}</span>)}
          </div>
        </section>
      )}

      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {loading && <div className="mut" role="status">Carregando…</div>}
      {failed && <div className="err" role="alert">Não consegui carregar. {(failed as Error).message}</div>}

      {!loading && !failed && (
        <section className="card" style={{ padding: '6px 20px' }}>
          {list.length === 0 && <div className="row mut">Nenhum ativo ainda. Cadastre uma instituição e um ativo abaixo.</div>}
          {held.filter((p) => p.active).map(row)}
          {others.concat(held.filter((p) => !p.active)).length > 0 && (
            <>
              <button className="btn" style={{ margin: '10px 0' }} onClick={() => setShowInactive(!showInactive)}>
                {showInactive ? 'Esconder zerados e desativados' : 'Mostrar zerados e desativados'}
              </button>
              {showInactive && others.concat(held.filter((p) => !p.active)).map(row)}
            </>
          )}
        </section>
      )}

      {(dists.data?.length ?? 0) > 0 && (
        <section className="card" style={{ padding: '6px 20px' }}>
          <h2>Rendimentos recentes</h2>
          {dists.data!.slice(0, 8).map((d) => (
            <div className="row" key={d.id} style={{ fontSize: 13 }}>
              <span style={{ flex: 1 }}>{fullDate(d.pay_date)} · {d.security_name} · {fmtQty(d.quantity)} × {fmtPrice(d.per_share)}{d.status === 'pendente' ? ' · a receber' : ''}</span>
              <strong style={{ color: 'var(--up)' }}>{formatBRL(d.total)}</strong>
            </div>
          ))}
          <div className="mut" style={{ fontSize: 12, margin: '6px 0' }}>Para apagar um rendimento, apague o lançamento dele em Lançamentos. Anunciado vira recebido lá também.</div>
        </section>
      )}

      {simulator}

      <section className="card form">
        <h2>Novo ativo · {env}</h2>
        {institutions.length === 0 ? (
          <>
            <div className="mut" style={{ marginBottom: 10 }}>Primeiro cadastre onde o investimento fica guardado (corretora ou banco).</div>
            <label>
              Nome da instituição
              <input value={instName} onChange={(e) => setInstName(e.target.value)} maxLength={80} placeholder="Ex.: Corretora XP" />
            </label>
            <div className="chips" style={{ marginTop: 14 }}>
              <button className="btn on primary" disabled={actions.addInstitution.isPending}
                onClick={async () => {
                  if (!instName.trim()) return setError('Informe o nome da instituição.')
                  if (await run(() => actions.addInstitution.mutateAsync({ environment: env, name: instName }), 'Instituição cadastrada.')) setInstName('')
                }}>Cadastrar instituição</button>
            </div>
          </>
        ) : (
          <>
            <div className="two">
              <label>
                Nome
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Maxi Renda" />
              </label>
              <label>
                Código (opcional)
                <input value={ticker} onChange={(e) => setTicker(e.target.value)} maxLength={20} placeholder="Ex.: MXRF11" />
              </label>
              <Drop label="Tipo" value={kind} options={(Object.keys(KIND_LABEL) as SecurityKind[]).map((k): [string, string] => [k, KIND_LABEL[k]])} onPick={(v) => setKind(v as SecurityKind)} />
              <Drop label="Guardado em" value={instId} options={institutions.map((a): [string, string] => [a.account_id, a.name])} onPick={setInst} />
            </div>
            <div className="chips" style={{ marginTop: 14 }}>
              <button className="btn on primary" disabled={actions.addSecurity.isPending}
                onClick={async () => {
                  if (!name.trim()) return setError('Informe o nome do ativo.')
                  if (await run(() => actions.addSecurity.mutateAsync({ environment: env, name, ticker, kind, account_id: instId }), 'Ativo cadastrado. Abra o ⋯ dele para registrar a primeira compra.')) { setName(''); setTicker('') }
                }}>Cadastrar ativo</button>
            </div>
          </>
        )}
      </section>
      <div className="mut">Comprar é aporte, não despesa. Vender: o lucro conta como receita e o prejuízo como despesa. Rendimento recebido é receita e não muda o custo.</div>
    </>
  )
}
