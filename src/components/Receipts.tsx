import { useState } from 'react'
import { ACCEPT } from '../lib/image'
import type { Env } from '../data/balances'
import { useAttachmentActions, useSignedUrl, useTxAttachments, type Attachment } from '../data/attachments'

const isPdf = (a: Pick<Attachment, 'mime_type'>) => a.mime_type === 'application/pdf'

export function Viewer({ a, onClose }: { a: Pick<Attachment, 'path' | 'file_name' | 'mime_type'>; onClose: () => void }) {
  const url = useSignedUrl(a.path)
  return (
    <div className="viewer" role="dialog" aria-label={`Comprovante ${a.file_name}`}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <strong style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.file_name}</strong>
        {url.data && <a className="btn" href={url.data} target="_blank" rel="noopener noreferrer">Abrir em outra aba</a>}
        <button className="btn" onClick={onClose} autoFocus>Fechar</button>
      </div>
      {url.isPending && <div role="status">Carregando…</div>}
      {url.isError && <div role="alert" className="err">Não consegui abrir o arquivo.</div>}
      {url.data && !isPdf(a) && <img src={url.data} alt={a.file_name} />}
      {url.data && isPdf(a) && <iframe title={a.file_name} src={url.data} style={{ flex: 1, border: 0, background: '#fff' }} />}
    </div>
  )
}

export function Thumb({ a, onOpen }: { a: Pick<Attachment, 'path' | 'file_name' | 'mime_type'>; onOpen: () => void }) {
  const url = useSignedUrl(a.path)
  return (
    <button type="button" className="thumb" aria-label={`Ver comprovante ${a.file_name}`} onClick={onOpen}>
      {isPdf(a) ? <span style={{ fontWeight: 700 }}>PDF</span> : url.data ? <img src={url.data} alt="" loading="lazy" /> : null}
    </button>
  )
}

// Comprovantes de um lançamento. Com `editable`, mostra o botão de remover.
export function TxReceipts({ txId, editable = false, addTo }: { txId: string; editable?: boolean; addTo?: Env }) {
  const list = useTxAttachments(txId)
  const { remove, upload } = useAttachmentActions()
  const [sending, setSending] = useState(false)
  const [view, setView] = useState<Attachment | null>(null)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState<string | null>(null)
  if (!list.data?.length && !addTo) return null
  return (
    <div style={{ marginTop: 10 }}>
      {Boolean(list.data?.length) && <div className="mut" style={{ fontSize: 12, marginBottom: 6 }}>Comprovantes</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {(list.data ?? []).map((a) => (
          <div key={a.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
            <Thumb a={a} onOpen={() => setView(a)} />
            {editable && (
              <button type="button" className="btn link" style={asking === a.id ? { color: 'var(--down)' } : undefined}
                onClick={async () => {
                  if (asking !== a.id) return setAsking(a.id)
                  try { await remove(a); setAsking(null) } catch (e) { setError((e as Error).message) }
                }}>
                {asking === a.id ? 'Confirmar' : 'Remover'}
              </button>
            )}
          </div>
        ))}
      </div>
      {addTo && (
        <label style={{ marginTop: 8 }}>
          {sending ? 'Enviando…' : 'Anexar comprovante (PNG, JPEG ou PDF até 2 MB)'}
          <input type="file" accept={ACCEPT} multiple disabled={sending} onChange={async (e) => {
            const picked = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (!picked.length) return
            setSending(true)
            const problems = await upload(txId, addTo, picked)
            setSending(false)
            setError(problems.join(' '))
          }} />
        </label>
      )}
      <div role="alert" className="err">{error}</div>
      {view && <Viewer a={view} onClose={() => setView(null)} />}
    </div>
  )
}
