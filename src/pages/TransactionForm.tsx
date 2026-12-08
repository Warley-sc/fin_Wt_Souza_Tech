import { useState } from 'react'
import { Drop, type Option } from '../components/Drop'
import { TxReceipts } from '../components/Receipts'
import { useAttachmentActions } from '../data/attachments'
import { ASSET_KINDS, useBalances, type Env } from '../data/balances'
import { useCards, useCardActions } from '../data/cards'
import { useCategories, usePaymentMethods } from '../data/catalog'
import { useTxActions, type Tx } from '../data/transactions'
import { cardDueDate, splitInstallments } from '../lib/cards'
import { ACCEPT, checkType } from '../lib/image'
import { centsToNumeric, formatBRL, parseBRL, toInputText } from '../lib/money'
import { fullDate } from '../lib/period'

export type FormState = {
  id?: string
  group?: string
  env: Env
  kind: 'despesa' | 'receita' | 'transferencia'
  amount: string
  desc: string
  date: string
  category: string
  sub: string
  method: string
  account: string
  to: string
  status: 'pago' | 'pendente'
  due: string
  notes: string
  how: 'conta' | 'cartao' | 'parcelado' // só em despesa nova
  card: string
  parcels: string
  firstDue: string
}

export const blankForm = (env: Env, today: string): FormState => ({
  env, kind: 'despesa', amount: '', desc: '', date: today, category: '', sub: '', method: '', account: '', to: '', status: 'pago', due: '', notes: '',
  how: 'conta', card: '', parcels: '1', firstDue: '',
})

// Transforma um lançamento da lista no formulário de edição.
export function formFromTx(t: Tx): FormState {
  const transfer = t.kind === 'transferencia'
  return {
    id: transfer ? undefined : t.id,
    group: transfer ? (t.transfer_group_id ?? undefined) : undefined,
    env: t.environment,
    kind: transfer ? 'transferencia' : t.kind === 'receita' ? 'receita' : 'despesa',
    amount: toInputText(t.amount),
    desc: t.description,
    date: t.occurred_on,
    category: t.category_parent_id ?? t.category_id ?? '',
    sub: t.category_parent_id ? (t.category_id ?? '') : '',
    method: t.payment_method_id ?? '',
    account: (transfer ? t.from_account_id : t.account_id) ?? '',
    to: transfer ? (t.to_account_id ?? '') : '',
    status: t.status,
    due: t.due_on ?? '',
    notes: t.notes ?? '',
    how: 'conta', card: '', parcels: '1', firstDue: '',
  }
}

export function TransactionForm({ initial, onDone, onCancel }: { initial: FormState; onDone: (message: string) => void; onCancel: () => void }) {
  const [f, setF] = useState<FormState>(initial)
  const [more, setMore] = useState(Boolean(initial.id || initial.group))
  const [error, setError] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const { upload } = useAttachmentActions()
  const balances = useBalances()
  const categories = useCategories()
  const methods = usePaymentMethods()
  const actions = useTxActions()
  const cardActions = useCardActions()
  const cards = useCards(f.env)
  const busy = actions.save.isPending || actions.transfer.isPending || cardActions.purchase.isPending || sending

  const accounts = (balances.data ?? []).filter((a) => a.environment === f.env && ASSET_KINDS.includes(a.kind))
  const cashKinds = ['carteira', 'caixa']
  const firstBank = accounts.find((a) => a.kind === 'banco') ?? accounts[0]
  const accountId = (accounts.find((a) => a.account_id === f.account) ?? firstBank)?.account_id ?? ''

  const allCats = categories.data ?? []
  const catOptions: Option[] = allCats.filter((c) => c.environment === f.env && c.kind === f.kind && !c.parent_id && c.active).map((c) => [c.id, c.name])
  const subOptions: Option[] = allCats.filter((c) => c.parent_id === f.category && c.active).map((c) => [c.id, c.name])
  const methodList = (methods.data ?? []).filter((m) => m.active && m.class !== 'credito')
  const methodOptions: Option[] = methodList.map((m) => [m.id, m.name])
  const creditMethod = (methods.data ?? []).find((m) => m.active && m.class === 'credito')
  const accountOptions: Option[] = accounts.map((a) => [a.account_id, a.name])
  const toOptions: Option[] = (balances.data ?? []).filter((a) => a.account_id !== accountId && ASSET_KINDS.includes(a.kind)).map((a) => [a.account_id, `${a.name} (${a.environment})`])

  const set = (patch: Partial<FormState>) => {
    setF({ ...f, ...patch })
    setError('')
  }
  const pickMethod = (id: string) => {
    const m = methodList.find((x) => x.id === id)
    const current = accounts.find((a) => a.account_id === accountId)
    let next = accountId
    if (m?.class === 'dinheiro') next = accounts.find((a) => cashKinds.includes(a.kind))?.account_id ?? accountId
    else if (current && cashKinds.includes(current.kind)) next = firstBank?.account_id ?? accountId
    set({ method: id, account: next })
  }

  const transfer = f.kind === 'transferencia'
  const isNew = !f.id && !f.group
  const buying = isNew && f.kind === 'despesa' && f.how !== 'conta' // compra no cartão ou parcelada
  const cardList = (cards.data ?? []).filter((c) => c.active)
  const card = cardList.find((c) => c.id === f.card) ?? cardList[0]
  const n = Number(f.parcels) || 1
  const parcelOptions: Option[] = Array.from({ length: 24 }, (_, i): [string, string] => [String(i + 1), i === 0 ? '1x (à vista)' : `${i + 1}x`])
  const cents = parseBRL(f.amount)
  const firstDue = f.how === 'cartao' ? (card?.closing_day && card?.due_day && f.date ? cardDueDate(card.closing_day, card.due_day, f.date) : '') : f.firstDue
  const preview = (() => {
    if (!buying || !cents || cents <= 0 || !firstDue) return ''
    const parts = splitInstallments(cents, n)
    const first = formatBRL(parts[0] / 100)
    return `${n}x de ${first}${parts[0] !== parts[n - 1] ? ' (a primeira leva a sobra de centavos)' : ''} · 1ª parcela vence ${fullDate(firstDue)}`
  })()
  const noun = f.kind === 'receita' ? 'Recebido' : 'Pago'

  function pickFiles(list: FileList | null) {
    const picked = Array.from(list ?? [])
    const bad = picked.map(checkType).find(Boolean)
    if (bad) return setError(bad)
    setError('')
    setFiles([...files, ...picked].slice(0, 6))
  }

  // Envia os comprovantes escolhidos. Se algo falhar, o lançamento já foi salvo: volta para a lista com o aviso.
  async function sendFiles(id: string): Promise<boolean> {
    if (!files.length) return false
    setSending(true)
    const problems = await upload(id, f.env, files)
    setSending(false)
    if (!problems.length) return false
    onDone(`Lançamento salvo, mas houve problema com o comprovante. ${problems.join(' ')} Abra o lançamento (⋯) e use "Anexar comprovante".`)
    return true
  }

  async function save() {
    const cents = parseBRL(f.amount)
    if (!cents || cents <= 0) return setError('Informe um valor válido, como 150,00.')
    if (!transfer && !f.desc.trim()) return setError('Informe a descrição.')
    if (!f.date) return setError('Informe a data.')
    try {
      if (transfer) {
        if (!accountId || !f.to || accountId === f.to) return setError('Escolha uma conta de destino diferente da origem.')
        await actions.transfer.mutateAsync({
          group_id: f.group, from_account_id: accountId, to_account_id: f.to, description: f.desc.trim() || 'Transferência',
          occurred_on: f.date, amount: centsToNumeric(cents), notes: f.notes,
        })
      } else if (buying) {
        if (f.how === 'cartao' && !card) return setError('Cadastre um cartão em Cartões e parcelas antes de lançar uma compra no cartão.')
        if (f.how === 'cartao' && (!card?.closing_day || !card?.due_day)) return setError('Informe os dias de fechamento e vencimento do cartão em Cartões e parcelas.')
        if (f.how === 'parcelado' && !f.firstDue) return setError('Informe o vencimento da primeira parcela.')
        const id = await cardActions.purchase.mutateAsync({
          environment: f.env, description: f.desc.trim(), occurred_on: f.date, amount: centsToNumeric(cents), installments: n,
          account_id: f.how === 'cartao' ? card!.id : null, category_id: f.sub || f.category || null,
          payment_method_id: f.how === 'cartao' ? (creditMethod?.id ?? null) : null, first_due_on: f.how === 'parcelado' ? f.firstDue : null, notes: f.notes,
        })
        if (await sendFiles(id)) return
      } else {
        if (!accountId) return setError('Escolha a conta.')
        const id = await actions.save.mutateAsync({
          id: f.id, environment: f.env, kind: f.kind === 'receita' ? 'receita' : 'despesa', description: f.desc.trim(), occurred_on: f.date, amount: centsToNumeric(cents),
          account_id: accountId, category_id: f.sub || f.category || null, payment_method_id: f.method || null,
          status: f.status, due_on: f.due || null, notes: f.notes,
        })
        if (await sendFiles(id)) return
      }
      onDone('Lançamento salvo.')
    } catch (e) {
      setSending(false)
      setError((e as Error).message)
    }
  }

  return (
    <section className="card form">
      <h2>{f.id || f.group ? 'Editar lançamento' : 'Novo lançamento'} · {f.env}</h2>
      <div className="two">
        <Drop label="Lançamento de" value={f.env} options={[['PF', 'Pessoa Física (PF)'], ['PJ', 'Pessoa Jurídica (PJ)']]} disabled={Boolean(f.id || f.group)}
          onPick={(v) => set({ env: v as Env, account: '', to: '', category: '', sub: '' })} />
        <Drop label="Tipo" value={f.kind} options={[['despesa', 'Despesa'], ['receita', 'Receita'], ['transferencia', 'Transferência']]} disabled={Boolean(f.id || f.group)}
          onPick={(v) => set({ kind: v as FormState['kind'], category: '', sub: '', to: '' })} />
        {!transfer && <Drop label="Categoria" value={f.category} options={catOptions} placeholder="Sem categoria" onPick={(v) => set({ category: v, sub: '' })} />}
        {isNew && f.kind === 'despesa' && (
          <Drop label="Como foi pago" value={f.how} options={[['conta', 'Na conta ou em dinheiro'], ['cartao', 'Cartão de crédito'], ['parcelado', 'Parcelado sem cartão (a pagar)']]}
            onPick={(v) => set({ how: v as FormState['how'] })} />
        )}
        {buying && f.how === 'cartao' && (
          cardList.length > 0
            ? <Drop label="Cartão" value={card?.id ?? ''} options={cardList.map((c): Option => [c.id, c.name])} onPick={(v) => set({ card: v })} />
            : <div className="mut">Nenhum cartão cadastrado. Cadastre em “Cartões e parcelas”.</div>
        )}
        {buying && <Drop label="Parcelas" value={String(n)} options={parcelOptions} onPick={(v) => set({ parcels: v })} />}
        {buying && f.how === 'parcelado' && (
          <label>
            Vencimento da 1ª parcela
            <input type="date" value={f.firstDue} onChange={(e) => set({ firstDue: e.target.value })} />
          </label>
        )}
        {!transfer && !buying && <Drop label="Meio de pagamento" value={f.method} options={methodOptions} placeholder="Não informar" onPick={pickMethod} />}
        {!buying && (
          <Drop label={transfer ? 'Conta de origem' : f.kind === 'receita' ? 'Conta que recebe' : 'Conta ou carteira'} value={accountId}
            options={accountOptions} onPick={(v) => set({ account: v, to: f.to === v ? '' : f.to })} />
        )}
        {transfer && <Drop label="Conta de destino" value={f.to} options={toOptions} onPick={(v) => set({ to: v })} />}
        <label>
          Valor (R$)
          <input value={f.amount} onChange={(e) => set({ amount: e.target.value })} inputMode="decimal" placeholder="0,00" style={{ fontWeight: 700 }} />
        </label>
        <label>
          Data
          <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
      </div>
      {preview && <div className="field mut" role="status">{preview}</div>}
      <label style={{ marginTop: 18 }}>
        Descrição
        <input value={f.desc} onChange={(e) => set({ desc: e.target.value })} placeholder={transfer ? 'Ex.: Reserva do mês' : 'Ex.: Compra no mercado'} maxLength={200} />
      </label>

      <button type="button" className="btn link" style={{ marginTop: 14 }} aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? '− Menos opções' : '+ Mais opções (vencimento, situação, observações…)'}
      </button>
      {more && (
        <>
          <div className="two">
            {!transfer && subOptions.length > 0 && <Drop label="Subcategoria" value={f.sub} options={subOptions} placeholder="Nenhuma" onPick={(v) => set({ sub: v })} />}
            {!transfer && !buying && <Drop label="Situação" value={f.status} options={[['pago', noun], ['pendente', 'Pendente']]} onPick={(v) => set({ status: v as FormState['status'] })} />}
            {!transfer && !buying && (
              <label>
                Vencimento
                <input type="date" value={f.due} onChange={(e) => set({ due: e.target.value })} />
              </label>
            )}
          </div>
          <label style={{ marginTop: 18 }}>
            Observações
            <textarea rows={3} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
          </label>
        </>
      )}

      {!transfer && (
        <div style={{ marginTop: 18 }}>
          {f.id && <TxReceipts txId={f.id} editable />}
          <label style={{ marginTop: 10 }}>
            Comprovante (foto PNG/JPEG ou PDF até 2 MB)
            <input type="file" accept={ACCEPT} multiple onChange={(e) => { pickFiles(e.target.files); e.target.value = '' }} />
          </label>
          {files.map((file, i) => (
            <div className="mut" key={`${file.name}-${i}`} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</span>
              <button type="button" className="btn link" onClick={() => setFiles(files.filter((_, k) => k !== i))}>tirar</button>
            </div>
          ))}
          {files.some((x) => x.type.startsWith('image/')) && <div className="mut" style={{ fontSize: 12 }}>As fotos são reduzidas antes de enviar.</div>}
        </div>
      )}
      {buying && <div className="field mut">A compra conta inteira como despesa na data da compra. As parcelas ficam como valores a pagar em “Cartões e parcelas”. Compra parcelada não se edita: se errar, apague e lance de novo.</div>}
      {f.kind === 'transferencia' && <div className="field mut">Transferência não é receita nem despesa. Entre PF e CNPJ ela aparece nos dois lados.</div>}
      <div role="alert" className="err" style={{ margin: '12px 0', minHeight: 20 }}>{error}</div>
      <div className="chips">
        <button type="button" className="btn on primary" disabled={busy} onClick={save}>
          {busy ? 'Salvando…' : f.id || f.group ? 'Salvar alterações' : 'Salvar lançamento'}
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </section>
  )
}
