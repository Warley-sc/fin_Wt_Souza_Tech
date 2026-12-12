import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BACKUP_TABLES, buildBackup, type Backup, type BackupTable } from '../lib/backup'
import { supabase } from '../lib/supabase'

const PAGE = 1000
// Ordem fixa para o arquivo sair sempre igual. As fotos do patrimônio não têm "id".
const ORDER: Partial<Record<BackupTable, string[]>> = { net_worth_snapshots: ['snap_on', 'environment'] }

const needSql = (m: string) =>
  /schema cache|does not exist|Could not find/i.test(m)
    ? 'Falta rodar algum SQL das fases anteriores (ou o 20261214000001_fase7_backup.sql) no Supabase. O backup precisa de todos.'
    : m

async function fetchAll(table: BackupTable): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select('*')
    for (const col of ORDER[table] ?? ['id']) q = q.order(col)
    const { data, error } = await q.range(from, from + PAGE - 1)
    if (error) throw new Error(needSql(error.message))
    out.push(...((data ?? []) as Record<string, unknown>[]))
    if (!data || data.length < PAGE) return out
  }
}

export async function makeBackup(): Promise<Backup> {
  const tables = {} as Record<BackupTable, Record<string, unknown>[]>
  for (const t of BACKUP_TABLES) tables[t] = await fetchAll(t)
  const { data, error } = await supabase.from('account_balances').select('account_id, balance')
  if (error) throw new Error(needSql(error.message))
  const balances: Record<string, number> = {}
  for (const r of data ?? []) balances[r.account_id as string] = Number(r.balance)
  return buildBackup(tables, balances, new Date().toISOString())
}

export function saveFile(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function useRestore() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (backup: unknown) => {
      const { error } = await supabase.rpc('restore_backup', { p_data: backup })
      if (error) throw new Error(needSql(error.message))
      await qc.invalidateQueries()
    },
  })
}

export type Usage = { table_name: string; row_count: number; bytes: number }
export function useUsage() {
  return useQuery({
    queryKey: ['usage'],
    retry: false,
    queryFn: async (): Promise<{ tables: Usage[]; receiptBytes: number }> => {
      const [u, a] = await Promise.all([supabase.rpc('db_usage'), supabase.from('attachments').select('size_bytes')])
      if (u.error) throw new Error(needSql(u.error.message))
      return {
        tables: (u.data ?? []).map((r: Usage) => ({ table_name: r.table_name, row_count: Number(r.row_count), bytes: Number(r.bytes) })),
        receiptBytes: (a.data ?? []).reduce((s, r) => s + Number(r.size_bytes), 0),
      }
    },
  })
}
