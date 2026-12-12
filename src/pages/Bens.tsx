import { useState } from 'react'
import { Drop } from '../components/Drop'
import { TxReceipts } from '../components/Receipts'
import { useAssetActions, useAssetEvents, useAssets, useLinkableExpenses } from '../data/assets'
import { CASH_KINDS, useBalances, type Env } from '../data/balances'
import { useCategories } from '../data/catalog'
import { assetTotals, CONDITION_LABEL, warranty, warrantyText, type Asset, type Condition } from '../lib/assets'
import { formatBRL, parseBRL, centsToNumeric, toInputText } from '../lib/money'
import { fullDate, todayBR } from '../lib/period'

const COND = (Object.keys(CONDITION_LABEL) as Condition[]).map((c): [string, string] => [c, CONDITION_LABEL[c]])
const moneyOrNull = (t: string) => (t.trim() ? parseBRL(t) : null)

function Events({ asset }: { asset: Asset }) {
  const events = useAssetEvents(asset.id)
  const actions = useAssetActions()
  const [desc, setDesc] = useState('')
  const [cost, setCost] = useState('')
  const [date, setDate] = useState(todayBR())
  const [error, setError] = useState('')
  async function add() {
    setError('')
    const c = moneyOrNull(cost)
    if (!desc.trim()) return setError('Descreva o que foi feito.')
    if (cost.trim() && c === null) return setError('Custo inválido. Use um valor como 89,90.')
    try {
      await actions.addEvent.mutateAsync({ environment: asset.environment, asset_id: asset.id, event_on: date, kind: 'manutencao', description: desc.trim(), cost: c === null ? null : centsToNumeric(c) })
      setDesc(''); setCost('')
    } catch (e) { setError((e as Error).message) }
  }
  return (
    <div style={{ marginTop: 10 }}>
      <div className="mut" style={{ fontSize: 12, marginBottom: 4 }}>Manutenção e anotações</div>
      {events.data?.length === 0 && <div className="mut" style={{ fontSize: 13 }}>Nada registrado.</div>}
      {events.data?.map((e) => (
        <div key={e.id} style={{ display: 'flex', gap: 10, fontSize: 13, flexWrap: 'wrap' }}>
          <span style={{ flex: 1 }}>{fullDate(e.event_on)} · {e.description}{e.cost ? ` · ${formatBRL(e.cost)}` : ''}</span>
          <button className="btn link" onClick={() => actions.removeEvent.mutate(e.id)}>Remover</button>
        </div>
      ))}
      <div className="two" style={{ marginTop: 8 }}>
        <label>O que foi feito<input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={200} placeholder="Ex.: troca de bateria" /></label>
        <label>Custo (opcional)<input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="0,00" /></label>
        <label>Data<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <div className="mut" style={{ fontSize: 12, marginTop: 4 }}>O custo aqui é só uma anotação. Se pagou, lance a despesa em Lançamentos.</div>
      {error && <div className="err" role="alert">{error}</div>}
      <div className="chips" style={{ marginTop: 8 }}><button className="btn" disabled={actions.addEvent.isPending} onClick={add}>Registrar</button></div>
    </div>
  )
}

export function Bens({ env }: { env: Env }) {
  const assets = useAssets(env)
  const balances = useBalances()
  const cats = useCategories()
  const actions = useAssetActions()
  const today = todayBR()
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [mode, setMode] = useState<null | 'edit' | 'sell'>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const [showSold, setShowSold] = useState(false)
  // edição / venda
  const [fWarranty, setFWarranty] = useState('')
  const [fCond, setFCond] = useState('bom')
  const [fResale, setFResale] = useState('')
  const [fNotes, setFNotes] = useState('')
  const [sPrice, setSPrice] = useState('')
  const [sDate, setSDate] = useState(today)
  const [sAcc, setSAcc] = useState('')
  const [sRecord, setSRecord] = useState(true)
  // novo bem
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [serial, setSerial] = useState('')
  const [pDate, setPDate] = useState(today)
  const [price, setPrice] = useState('')
  const [wDate, setWDate] = useState('')
  const [cond, setCond] = useState('novo')
  const [resale, setResale] = useState('')
  const [notes, setNotes] = useState('')
  const [how, setHow] = useState<'criar' | 'ligar' | 'nao'>('criar')
  const [payAcc, setPayAcc] = useState('')
  const [catId, setCatId] = useState('')
  const [linkId, setLinkId] = useState('')
  const linkable = useLinkableExpenses(env, how === 'ligar')

  const cash = (balances.data ?? []).filter((a) => a.environment === env && CASH_KINDS.includes(a.kind))
  const payId = cash.find((a) => a.account_id === payAcc)?.account_id ?? cash[0]?.account_id ?? ''
  const saleId = cash.find((a) => a.account_id === sAcc)?.account_id ?? cash[0]?.account_id ?? ''
  const expCats = (cats.data ?? []).filter((c) => c.environment === env && c.kind === 'despesa' && c.active)
  const list = assets.data ?? []
  const active = list.filter((a) => a.status === 'ativo')
  const sold = list.filter((a) => a.status === 'vendido')
  const sum = assetTotals(list)

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setError(''); setOk('')
    try { await fn(); setOk(msg); return true } catch (e) { setError((e as Error).message); return false }
  }
  const toggle = (a: Asset) => {
    setOpen(open === a.id ? null : a.id); setMode(null); setConfirmDel(false); setError(''); setOk('')
  }
  const startEdit = (a: Asset) => {
    setMode(mode === 'edit' ? null : 'edit')
    setFWarranty(a.warranty_until ?? ''); setFCond(a.condition); setFResale(a.resale_estimate === null ? '' : toInputText(a.resale_estimate)); setFNotes(a.notes ?? '')
  }

  async function saveEdit(a: Asset) {
    const r = moneyOrNull(fResale)
    if (fResale.trim() && r === null) return setError('Valor de revenda inválido. Use um valor como 1.500,00.')
    if (await run(() => actions.update.mutateAsync({ id: a.id, warranty_until: fWarranty || null, condition: fCond, resale_estimate: r === null ? null : centsToNumeric(r), notes: fNotes.trim() || null }), 'Bem atualizado.')) setMode(null)
  }
  async function sell(a: Asset) {
    const p = parseBRL(sPrice || '0')
    if (p === null) return setError('Valor da venda inválido. Use um valor como 1.200,00, ou 0.')
    if (sRecord && p > 0 && !saleId) return setError('Cadastre uma conta ou carteira antes.')
    if (await run(() => actions.sell.mutateAsync({ id: a.id, sold_on: sDate, price: centsToNumeric(p), account_id: sRecord && p > 0 ? saleId : null }), sRecord && p > 0 ? 'Venda registrada e lançada como receita.' : 'Bem marcado como vendido.')) setMode(null)
  }

  async function create() {
    const p = parseBRL(price || '0')
    if (!name.trim()) return setError('Informe o nome do bem.')
    if (p === null) return setError('Valor pago inválido. Use um valor como 3.000,00.')
    const r = moneyOrNull(resale)
    if (resale.trim() && r === null) return setError('Valor de revenda inválido.')
    if (how === 'criar' && (p <= 0 || !payId)) return setError(p <= 0 ? 'Para criar a despesa, informe o valor pago.' : 'Cadastre uma conta ou carteira antes.')
    if (how === 'ligar' && !linkId) return setError('Escolha a despesa que pagou este bem.')
    const done = await run(() => actions.create.mutateAsync({
      environment: env, name: name.trim(), category: category.trim(), serial: serial.trim(), purchase_on: pDate, price: centsToNumeric(p), warranty_until: wDate, condition: cond,
      resale: r === null ? null : centsToNumeric(r), notes: notes.trim(), transaction_id: how === 'ligar' ? linkId : null, pay_account_id: how === 'criar' ? payId : null,
      category_id: how === 'criar' && catId ? catId : null,
    }), how === 'criar' ? 'Bem cadastrado e despesa lançada.' : 'Bem cadastrado.')
    if (done) { setName(''); setCategory(''); setSerial(''); setPrice(''); setWDate(''); setResale(''); setNotes(''); setLinkId('') }
  }

  const row = (a: Asset) => {
    const w = a.status === 'ativo' ? warranty(a.warranty_until, today) : null
    const wColor = w?.state === 'expired' ? 'var(--down)' : w?.state === 'soon' ? '#f59e0b' : undefined
    return (
      <div className="row" key={a.id} style={{ flexWrap: 'wrap', opacity: a.status === 'vendido' ? 0.65 : 1 }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          {a.name}
          <div className="mut" style={{ fontSize: 12 }}>
            {[a.category, `comprado em ${fullDate(a.purchase_on)}`, `estado ${CONDITION_LABEL[a.condition].toLowerCase()}`].filter(Boolean).join(' · ')}
          </div>
          {w && <div style={{ fontSize: 12, color: wColor }} className={wColor ? undefined : 'mut'}>{warrantyText(w)}{a.warranty_until ? ` (até ${fullDate(a.warranty_until)})` : ''}</div>}
          {a.status === 'vendido' && <div className="mut" style={{ fontSize: 12 }}>Vendido em {a.sold_on ? fullDate(a.sold_on) : ''} por {formatBRL(a.sold_price ?? 0)}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <strong>{formatBRL(a.purchase_price)}</strong>
          {a.status === 'ativo' && <div className="mut" style={{ fontSize: 12 }}>{a.resale_estimate === null ? 'sem estimativa de revenda' : `revenda ~ ${formatBRL(a.resale_estimate)}`}</div>}
        </div>
        <button className="btn" aria-label={`Detalhes de ${a.name}`} aria-expanded={open === a.id} onClick={() => toggle(a)}>⋯</button>
        {open === a.id && (
          <div style={{ flexBasis: '100%' }}>
            {(a.serial_number || a.notes) && <div className="mut" style={{ fontSize: 13 }}>{[a.serial_number && `Série: ${a.serial_number}`, a.notes].filter(Boolean).join(' · ')}</div>}
            {a.status === 'ativo' && (
              <div className="chips" style={{ marginTop: 8 }}>
                <button className="btn" onClick={() => startEdit(a)}>Garantia, estado e revenda</button>
                <button className="btn" onClick={() => { setMode(mode === 'sell' ? null : 'sell'); setSPrice(''); setSDate(today); setSRecord(true) }}>Vender</button>
                <button className="btn" style={confirmDel ? { color: 'var(--down)' } : undefined}
                  onClick={() => (confirmDel ? run(() => actions.remove.mutateAsync(a.id), 'Bem apagado. A despesa da compra, se existir, continua em Lançamentos.') : setConfirmDel(true))}>
                  {confirmDel ? 'Confirmar: apagar' : 'Apagar bem'}
                </button>
              </div>
            )}
            {mode === 'edit' && open === a.id && (
              <div className="card form" style={{ marginTop: 10 }}>
                <div className="two">
                  <label>Garantia até<input type="date" value={fWarranty} onChange={(e) => setFWarranty(e.target.value)} /></label>
                  <Drop label="Estado" value={fCond} options={COND} onPick={setFCond} />
                  <label>Valor de revenda (estimativa, R$)<input value={fResale} onChange={(e) => setFResale(e.target.value)} inputMode="decimal" placeholder="1.500,00" /></label>
                  <label>Anotações<input value={fNotes} onChange={(e) => setFNotes(e.target.value)} maxLength={500} /></label>
                </div>
                <div className="chips" style={{ marginTop: 10 }}>
                  <button className="btn on primary" disabled={actions.update.isPending} onClick={() => saveEdit(a)}>Salvar</button>
                  <button className="btn" onClick={() => setMode(null)}>Cancelar</button>
                </div>
              </div>
            )}
            {mode === 'sell' && open === a.id && (
              <div className="card form" style={{ marginTop: 10 }}>
                <div className="two">
                  <label>Valor da venda (R$)<input value={sPrice} onChange={(e) => setSPrice(e.target.value)} inputMode="decimal" placeholder="1.200,00" autoFocus /></label>
                  <label>Data<input type="date" value={sDate} onChange={(e) => setSDate(e.target.value)} /></label>
                </div>
                <div className="chips" style={{ marginTop: 8 }}>
                  <button className={`btn${sRecord ? ' on' : ''}`} aria-pressed={sRecord} onClick={() => setSRecord(true)}>Lançar como receita</button>
                  <button className={`btn${!sRecord ? ' on' : ''}`} aria-pressed={!sRecord} onClick={() => setSRecord(false)}>Só marcar como vendido</button>
                </div>
                {sRecord && <Drop label="Entrou em" value={saleId} options={cash.map((c): [string, string] => [c.account_id, c.name])} onPick={setSAcc} />}
                <div className="mut" style={{ fontSize: 12, marginTop: 6 }}>O valor da venda entra inteiro como receita (categoria “Venda de bens”).</div>
                <div className="chips" style={{ marginTop: 10 }}>
                  <button className="btn on primary" disabled={actions.sell.isPending} onClick={() => sell(a)}>Registrar venda</button>
                  <button className="btn" onClick={() => setMode(null)}>Cancelar</button>
                </div>
              </div>
            )}
            {a.transaction_id ? <TxReceipts txId={a.transaction_id} editable addTo={env} /> : <div className="mut" style={{ fontSize: 12, marginTop: 8 }}>Sem despesa ligada: não há onde guardar nota e garantia. Para ter documentos aqui, ligue o bem a uma despesa.</div>}
            <Events asset={a} />
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <section className="hero">
        <div style={{ color: '#F4F4F5' }}>Bens ativos · {sum.count}</div>
        <div className="val" style={{ fontFamily: 'Sora, sans-serif', fontSize: 32, fontWeight: 700 }}>{formatBRL(sum.paid)}</div>
        <div style={{ color: '#F4F4F5' }}>
          pago na compra · revenda estimada {formatBRL(sum.resale)}{sum.withoutResale > 0 ? ` (${sum.withoutResale} sem estimativa)` : ''}
        </div>
        <div style={{ fontSize: 12, opacity: 0.8, marginTop: 6 }}>Estimativa sua. Os bens ficam fora do patrimônio líquido padrão.</div>
      </section>

      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {assets.isPending && <div className="mut" role="status">Carregando…</div>}
      {assets.error && <div className="err" role="alert">Não consegui carregar. {(assets.error as Error).message}</div>}

      {assets.data && (
        <section className="card" style={{ padding: '6px 20px' }}>
          {active.length === 0 && <div className="row mut">Nenhum bem ainda. Cadastre o primeiro abaixo.</div>}
          {active.map(row)}
          {sold.length > 0 && (
            <>
              <button className="btn" style={{ margin: '10px 0' }} onClick={() => setShowSold(!showSold)}>{showSold ? 'Esconder vendidos' : `Mostrar vendidos (${sold.length})`}</button>
              {showSold && sold.map(row)}
            </>
          )}
        </section>
      )}

      <section className="card form">
        <h2>Novo bem · {env}</h2>
        <div className="two">
          <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Notebook" /></label>
          <label>Tipo (opcional)<input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={40} placeholder="Ex.: Eletrônico" /></label>
          <label>Data da compra<input type="date" value={pDate} onChange={(e) => setPDate(e.target.value)} /></label>
          <label>Valor pago (R$)<input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="3.000,00" /></label>
          <label>Garantia até (opcional)<input type="date" value={wDate} onChange={(e) => setWDate(e.target.value)} /></label>
          <Drop label="Estado" value={cond} options={COND} onPick={setCond} />
          <label>Número de série (opcional)<input value={serial} onChange={(e) => setSerial(e.target.value)} maxLength={80} /></label>
          <label>Revenda estimada (opcional, R$)<input value={resale} onChange={(e) => setResale(e.target.value)} inputMode="decimal" placeholder="1.500,00" /></label>
        </div>
        <label style={{ marginTop: 8 }}>Anotações (opcional)<input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></label>

        <div className="mut" style={{ margin: '12px 0 6px' }}>Como registrar o pagamento? Assim a compra não é lançada duas vezes.</div>
        <div className="chips">
          <button className={`btn${how === 'criar' ? ' on' : ''}`} aria-pressed={how === 'criar'} onClick={() => setHow('criar')}>Criar a despesa agora</button>
          <button className={`btn${how === 'ligar' ? ' on' : ''}`} aria-pressed={how === 'ligar'} onClick={() => setHow('ligar')}>Já lancei a despesa</button>
          <button className={`btn${how === 'nao' ? ' on' : ''}`} aria-pressed={how === 'nao'} onClick={() => setHow('nao')}>Não lançar</button>
        </div>
        {how === 'criar' && (
          <div className="two" style={{ marginTop: 8 }}>
            <Drop label="Pago com" value={payId} options={cash.map((c): [string, string] => [c.account_id, c.name])} onPick={setPayAcc} />
            <Drop label="Categoria (opcional)" value={catId} placeholder="Sem categoria" options={expCats.map((c): [string, string] => [c.id, c.name])} onPick={setCatId} />
          </div>
        )}
        {how === 'ligar' && (
          <div style={{ marginTop: 8 }}>
            {linkable.isPending && <div className="mut">Carregando despesas…</div>}
            {linkable.data && linkable.data.length === 0 && <div className="mut">Nenhuma despesa recente sem bem ligado.</div>}
            {linkable.data && linkable.data.length > 0 && (
              <Drop label="Despesa que pagou o bem" value={linkId} placeholder="Escolher despesa" onPick={(id) => {
                setLinkId(id)
                const t = linkable.data?.find((x) => x.id === id)
                if (t) { setPrice(toInputText(t.amount)); setPDate(t.occurred_on) }
              }} options={linkable.data.map((t): [string, string] => [t.id, `${fullDate(t.occurred_on)} · ${t.description} · ${formatBRL(t.amount)}`])} />
            )}
          </div>
        )}
        {how === 'nao' && <div className="mut" style={{ marginTop: 8, fontSize: 13 }}>O bem fica só no inventário. Nenhuma despesa é criada.</div>}
        <div className="chips" style={{ marginTop: 14 }}>
          <button className="btn on primary" disabled={actions.create.isPending} onClick={create}>Cadastrar bem</button>
        </div>
      </section>
    </>
  )
}
