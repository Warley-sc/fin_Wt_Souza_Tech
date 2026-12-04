import { useState } from 'react'
import { Thumb, Viewer } from '../components/Receipts'
import type { Env } from '../data/balances'
import { useReceipts, type Receipt } from '../data/attachments'
import { formatBRL } from '../lib/money'
import { fullDate } from '../lib/period'

export function Comprovantes({ env }: { env: Env | null }) {
  const list = useReceipts(env)
  const [view, setView] = useState<Receipt | null>(null)
  const items = list.data ?? []
  return (
    <>
      <div className="mut">Para anexar, edite um lançamento e escolha o arquivo em “Comprovante”. Fotos são reduzidas antes de enviar e ficam em um espaço privado, só seu.</div>
      {list.isPending && <div className="mut" role="status">Carregando…</div>}
      {list.isError && <div className="err" role="alert">Não consegui carregar os comprovantes. {(list.error as Error).message}</div>}
      {list.data && items.length === 0 && <section className="card">Nenhum comprovante ainda.</section>}
      <section className="gallery">
        {items.map((a) => (
          <div key={a.id} className="shot" style={{ cursor: 'default' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', aspectRatio: '3/4', width: '100%' }}>
              <ThumbBig a={a} onOpen={() => setView(a)} />
            </span>
            <div>
              <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.tx?.description ?? 'Lançamento'}</strong>
              <span className="mut" style={{ aspectRatio: 'auto' }}>
                {a.tx ? `${fullDate(a.tx.occurred_on)} · ${formatBRL(a.tx.amount)}` : ''}{env === null ? ` · ${a.environment}` : ''}
              </span>
            </div>
          </div>
        ))}
      </section>
      {view && <Viewer a={view} onClose={() => setView(null)} />}
    </>
  )
}

function ThumbBig({ a, onOpen }: { a: Receipt; onOpen: () => void }) {
  return (
    <span style={{ width: '100%', height: '100%', display: 'block' }}>
      <Thumb a={a} onOpen={onOpen} />
    </span>
  )
}
