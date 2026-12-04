import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { prepareFile } from '../lib/image'
import type { Env } from './balances'
import { friendlyError, type Tx } from './transactions'

const BUCKET = 'receipts'

export type Attachment = {
  id: string
  environment: Env
  transaction_id: string
  path: string
  file_name: string
  mime_type: 'image/png' | 'image/jpeg' | 'application/pdf'
  size_bytes: number
  created_at: string
}
const COLUMNS = 'id, environment, transaction_id, path, file_name, mime_type, size_bytes, created_at'

export function useTxAttachments(txId: string | undefined) {
  return useQuery({
    queryKey: ['attachments', 'tx', txId],
    enabled: Boolean(txId),
    queryFn: async (): Promise<Attachment[]> => {
      const { data, error } = await supabase.from('attachments').select(COLUMNS).eq('transaction_id', txId!).order('created_at')
      if (error) throw new Error(friendlyError(error.message))
      return (data ?? []) as Attachment[]
    },
  })
}

export type Receipt = Attachment & { tx: Tx | null }

// Galeria: anexos mais recentes + o lançamento a que pertencem.
export function useReceipts(env: Env | null) {
  return useQuery({
    queryKey: ['attachments', 'gallery', env],
    queryFn: async (): Promise<Receipt[]> => {
      let q = supabase.from('attachments').select(COLUMNS)
      if (env) q = q.eq('environment', env)
      const { data, error } = await q.order('created_at', { ascending: false }).limit(200)
      if (error) throw new Error(friendlyError(error.message))
      const list = (data ?? []) as Attachment[]
      const ids = [...new Set(list.map((a) => a.transaction_id))]
      const txs = new Map<string, Tx>()
      for (let i = 0; i < ids.length; i += 100) {
        const r = await supabase
          .from('transaction_list')
          .select('id, environment, kind, description, occurred_on, amount, category_name, category_parent_name')
          .in('id', ids.slice(i, i + 100))
        if (r.error) throw new Error(friendlyError(r.error.message))
        for (const t of (r.data ?? []) as unknown as Tx[]) txs.set(t.id, t)
      }
      return list.map((a) => ({ ...a, tx: txs.get(a.transaction_id) ?? null }))
    },
  })
}

// Link temporário (5 min) para ver o arquivo. O bucket é privado.
export function useSignedUrl(path: string) {
  return useQuery({
    queryKey: ['signed', path],
    staleTime: 4 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300)
      if (error || !data) throw new Error('Não consegui abrir o arquivo.')
      return data.signedUrl
    },
  })
}

export function useAttachmentActions() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['attachments'] })

  // Envia os arquivos de um lançamento. Devolve mensagens de erro (vazio se tudo certo).
  async function upload(txId: string, env: Env, files: File[]): Promise<string[]> {
    const problems: string[] = []
    const { data: sess } = await supabase.auth.getSession()
    const uid = sess.session?.user.id
    if (!uid) return ['Sessão expirada. Entre de novo para enviar comprovantes.']
    for (const file of files) {
      try {
        const p = await prepareFile(file)
        const path = `${uid}/${env}/${crypto.randomUUID()}.${p.mime === 'application/pdf' ? 'pdf' : 'jpg'}`
        const up = await supabase.storage.from(BUCKET).upload(path, p.blob, { contentType: p.mime, upsert: false })
        if (up.error) throw new Error(friendlyError(up.error.message))
        const row = await supabase.from('attachments').insert({
          environment: env, transaction_id: txId, path, file_name: p.name, mime_type: p.mime, size_bytes: p.blob.size,
        })
        if (row.error) {
          await supabase.storage.from(BUCKET).remove([path])
          throw new Error(friendlyError(row.error.message))
        }
      } catch (e) {
        problems.push((e as Error).message)
      }
    }
    await refresh()
    return problems
  }

  async function remove(a: Pick<Attachment, 'id' | 'path'>) {
    const f = await supabase.storage.from(BUCKET).remove([a.path])
    if (f.error) throw new Error('Não consegui apagar o arquivo. Tente de novo.')
    const r = await supabase.from('attachments').delete().eq('id', a.id)
    if (r.error) throw new Error(friendlyError(r.error.message))
    await refresh()
  }

  return { upload, remove }
}
