import { useState } from 'react'
import { Drop } from '../components/Drop'
import type { Env } from '../data/balances'
import { useCategories, useCategoryActions, type Category } from '../data/catalog'

export function Categorias({ env }: { env: Env }) {
  const cats = useCategories()
  const actions = useCategoryActions()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'despesa' | 'receita'>('despesa')
  const [parent, setParent] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')

  const all = (cats.data ?? []).filter((c) => c.environment === env)
  const mains = (k: string) => all.filter((c) => c.kind === k && !c.parent_id)
  const subsOf = (id: string) => all.filter((c) => c.parent_id === id)
  const parentOptions: Array<[string, string]> = [['', 'Nenhuma (categoria principal)'], ...mains(kind).filter((c) => c.active).map((c): [string, string] => [c.id, c.name])]

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setError(''); setOk('')
    try { await fn(); setOk(msg); setEditing(null); setConfirm(null) } catch (e) { setError((e as Error).message) }
  }
  const add = () => {
    if (!name.trim()) return setError('Informe o nome da categoria.')
    return run(async () => {
      await actions.add.mutateAsync({ environment: env, name, kind, parent_id: parent || null })
      setName('')
    }, 'Categoria criada.')
  }

  const line = (c: Category, sub = false) => (
    <div key={c.id} className="row" style={{ paddingLeft: sub ? 24 : 0, opacity: c.active ? 1 : 0.55, flexWrap: 'wrap' }}>
      {editing === c.id ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
          <input aria-label={`Novo nome de ${c.name}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={80} autoFocus />
          <button className="btn on primary" onClick={() => run(() => actions.rename.mutateAsync({ id: c.id, name: text }), 'Nome alterado.')}>Salvar</button>
          <button className="btn" onClick={() => setEditing(null)}>Cancelar</button>
        </div>
      ) : (
        <>
          <span style={{ flex: 1 }}>{sub ? '↳ ' : ''}{c.name}{c.active ? '' : ' (desativada)'}</span>
          <div className="chips">
            <button className="btn" onClick={() => { setEditing(c.id); setText(c.name); setConfirm(null) }}>Renomear</button>
            <button className="btn" onClick={() => run(() => actions.setActive.mutateAsync({ id: c.id, active: !c.active }), c.active ? 'Categoria desativada.' : 'Categoria reativada.')}>
              {c.active ? 'Desativar' : 'Reativar'}
            </button>
            <button className="btn" style={confirm === c.id ? { color: 'var(--down)', borderColor: 'var(--down)' } : undefined}
              onClick={() => (confirm === c.id ? run(() => actions.remove.mutateAsync(c.id), 'Categoria apagada.') : setConfirm(c.id))}>
              {confirm === c.id ? 'Confirmar' : 'Apagar'}
            </button>
          </div>
        </>
      )}
    </div>
  )

  const group = (k: 'despesa' | 'receita', title: string) => (
    <section className="card" style={{ padding: '6px 20px' }}>
      <h2 style={{ fontSize: 15 }}>{title}</h2>
      {mains(k).length === 0 && <div className="row mut">Nenhuma categoria.</div>}
      {mains(k).map((c) => (
        <div key={c.id}>
          {line(c)}
          {subsOf(c.id).map((s) => line(s, true))}
        </div>
      ))}
    </section>
  )

  return (
    <>
      <section className="card form">
        <h2>Nova categoria · {env}</h2>
        <div className="two">
          <Drop label="Tipo" value={kind} options={[['despesa', 'Despesa'], ['receita', 'Receita']]} onPick={(v) => { setKind(v as 'despesa' | 'receita'); setParent('') }} />
          <Drop label="Dentro de" value={parent} options={parentOptions} onPick={setParent} />
        </div>
        <label style={{ marginTop: 14 }}>
          Nome
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Academia" onKeyDown={(e) => e.key === 'Enter' && add()} />
        </label>
        <div className="chips" style={{ marginTop: 14 }}>
          <button className="btn on primary" disabled={actions.add.isPending} onClick={add}>Criar categoria</button>
        </div>
      </section>
      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
      {cats.isPending && <div className="mut" role="status">Carregando…</div>}
      {cats.isError && <div className="err" role="alert">Não consegui carregar as categorias.</div>}
      {cats.data && <>{group('despesa', 'Despesas')}{group('receita', 'Receitas')}</>}
      <div className="mut">Categoria com lançamentos ou subcategorias não pode ser apagada: desative, e o histórico continua intacto. Cada categoria só tem um nível de subcategoria.</div>
    </>
  )
}
