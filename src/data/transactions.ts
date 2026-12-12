import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { ReportRow } from '../lib/report'
import type { Env } from './balances'

export type Tx = {
  id: string
  environment: Env
  kind: 'receita' | 'despesa' | 'transferencia' | 'ajuste'
  description: string
  occurred_on: string
  due_on: string | null
  settled_on: string | null
  status: 'pago' | 'pendente'
  notes: string | null
  payment_method_id: string | null
  payment_method: string | null
  transfer_group_id: string | null
  amount: number
  account_id: string | null
  account_name: string | null
  from_account_id: string | null
  from_account_name: string | null
  to_account_id: string | null
  to_account_name: string | null
  category_id: string | null
  category_name: string | null
  category_parent_id: string | null
  category_parent_name: string | null
}

const COLUMNS =
  'id, environment, kind, description, occurred_on, due_on, settled_on, status, notes, payment_method_id, payment_method, transfer_group_id, amount, account_id, account_name, from_account_id, from_account_name, to_account_id, to_account_name, category_id, category_name, category_parent_id, category_parent_name'

// Só o período que está na tela (até 1000 lançamentos).
export function useTransactions(env: Env | null, from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ['tx', env, from, to],
    enabled,
    queryFn: async (): Promise<Tx[]> => {
      let q = supabase.from('transaction_list').select(COLUMNS).gte('occurred_on', from).lte('occurred_on', to)
      if (env) q = q.eq('environment', env)
      const { data, error } = await q.order('occurred_on', { ascending: false }).order('description').order('id').limit(1000)
      if (error) throw new Error(friendlyError(error.message))
      return (data ?? []) as Tx[]
    },
  })
}

// Todos os lançamentos do período, em páginas de 1000 (usado na exportação CSV).
export async function fetchAllTransactions(env: Env | null, from: string, to: string): Promise<Tx[]> {
  const all: Tx[] = []
  for (let start = 0; ; start += 1000) {
    let q = supabase.from('transaction_list').select(COLUMNS).gte('occurred_on', from).lte('occurred_on', to)
    if (env) q = q.eq('environment', env)
    const { data, error } = await q.order('occurred_on', { ascending: true }).order('description').order('id').range(start, start + 999)
    if (error) throw new Error(friendlyError(error.message))
    all.push(...((data ?? []) as Tx[]))
    if (!data || data.length < 1000) return all
  }
}

// Lançamentos pendentes (a pagar e a receber), os mais próximos primeiro.
export function useUpcoming(env: Env | null) {
  return useQuery({
    queryKey: ['upcoming', env],
    queryFn: async (): Promise<Tx[]> => {
      let q = supabase.from('transaction_list').select(COLUMNS).eq('status', 'pendente').in('kind', ['receita', 'despesa'])
      if (env) q = q.eq('environment', env)
      const { data, error } = await q.order('due_on', { ascending: true, nullsFirst: false }).order('occurred_on').limit(8)
      if (error) throw new Error(friendlyError(error.message))
      return (data ?? []) as Tx[]
    },
  })
}

// Totais por mês e categoria, calculados no banco.
export function useReport(env: Env | null, from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ['report', env, from, to],
    enabled,
    queryFn: async (): Promise<ReportRow[]> => {
      const { data, error } = await supabase.rpc('report_rows', { p_environment: env, p_from: from, p_to: to })
      if (error) throw new Error(friendlyError(error.message))
      return (data ?? []) as ReportRow[]
    },
  })
}

export type TxInput = {
  id?: string
  environment: Env
  kind: 'receita' | 'despesa'
  description: string
  occurred_on: string
  amount: string
  account_id: string
  category_id: string | null
  payment_method_id: string | null
  status: 'pago' | 'pendente'
  due_on: string | null
  notes: string
}

export type TransferInput = {
  group_id?: string
  from_account_id: string
  to_account_id: string
  description: string
  occurred_on: string
  amount: string
  notes: string
}

export function friendlyError(message: string): string {
  if (/schema cache|does not exist|Could not find the (function|table)/i.test(message))
    return 'Falta rodar um SQL da fase 2 no Supabase (arquivos 20261202000001 e 20261202000002, no SQL Editor).'
  if (/row-level security|permission denied/i.test(message)) return 'Sem permissão. Saia e entre de novo no app.'
  if (/Failed to fetch|NetworkError/i.test(message)) return 'Sem conexão com o Supabase. Confira a internet e tente de novo.'
  return message
}

export function useTxActions() {
  const qc = useQueryClient()
  const refresh = () =>
    Promise.all(['tx', 'upcoming', 'report', 'balances'].map((key) => qc.invalidateQueries({ queryKey: [key] })))

  const run = async <T,>(call: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T | null> => {
    const { data, error } = await call
    if (error) throw new Error(friendlyError(error.message))
    await refresh()
    return data
  }

  const save = useMutation({
    mutationFn: async (v: TxInput): Promise<string> =>
      (await run<string>(
        supabase.rpc('save_transaction', {
          p_environment: v.environment,
          p_kind: v.kind,
          p_description: v.description,
          p_occurred_on: v.occurred_on,
          p_amount: v.amount,
          p_account_id: v.account_id,
          p_category_id: v.category_id,
          p_payment_method_id: v.payment_method_id,
          p_status: v.status,
          p_due_on: v.due_on,
          p_notes: v.notes,
          p_id: v.id ?? null,
        }),
      )) as string,
  })
  const transfer = useMutation({
    mutationFn: (v: TransferInput) =>
      run(
        supabase.rpc('save_transfer', {
          p_from_account_id: v.from_account_id,
          p_to_account_id: v.to_account_id,
          p_description: v.description,
          p_occurred_on: v.occurred_on,
          p_amount: v.amount,
          p_notes: v.notes,
          p_group_id: v.group_id ?? null,
        }),
      ),
  })
  // Apaga lançamentos e também os arquivos de comprovante deles.
  const removeMany = useMutation({
    mutationFn: async (ids: string[]) => {
      const paths = await run<string[]>(supabase.rpc('delete_transactions', { p_ids: ids }))
      await qc.invalidateQueries({ queryKey: ['attachments'] })
      if (paths?.length) await supabase.storage.from('receipts').remove(paths) // se falhar, só sobra um arquivo solto e invisível
    },
  })
  const remove = useMutation({ mutationFn: (id: string) => removeMany.mutateAsync([id]) })
  const pay = useMutation({ mutationFn: (id: string) => run(supabase.rpc('mark_paid', { p_id: id, p_paid: true })) })
  return { save, transfer, remove, removeMany, pay }
}

// Lançamentos pendentes com vencimento (para calendário e projeção). Pode ser PF ou PJ.
export function usePendingDue(env: Env) {
  return useQuery({
    queryKey: ['upcoming', 'due', env],
    queryFn: async (): Promise<Tx[]> => {
      const { data, error } = await supabase.from('transaction_list').select(COLUMNS).eq('environment', env).eq('status', 'pendente').in('kind', ['receita', 'despesa'])
        .order('due_on', { ascending: true, nullsFirst: false }).limit(1000)
      if (error) throw new Error(friendlyError(error.message))
      return (data ?? []).map((t) => ({ ...(t as unknown as Tx), amount: Number(t.amount) }))
    },
  })
}
