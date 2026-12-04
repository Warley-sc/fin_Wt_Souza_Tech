import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Env } from './balances'
import { friendlyError } from './transactions'

export type Budget = { id: string; environment: Env; category_id: string; amount: number }

const needSql = (m: string) =>
  /schema cache|does not exist|Could not find the table/i.test(m)
    ? 'Falta rodar o SQL 20261204000001_fase2_orcamentos.sql no Supabase (SQL Editor).'
    : friendlyError(m)

export function useBudgets(env: Env) {
  return useQuery({
    queryKey: ['budgets', env],
    queryFn: async (): Promise<Budget[]> => {
      const { data, error } = await supabase.from('budgets').select('id, environment, category_id, amount').eq('environment', env)
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map((b) => ({ ...b, amount: Number(b.amount) })) as Budget[]
    },
  })
}

export function useBudgetActions() {
  const qc = useQueryClient()
  const done = () => qc.invalidateQueries({ queryKey: ['budgets'] })
  const save = useMutation({
    mutationFn: async (v: { env: Env; category_id: string; amount: string; id?: string }) => {
      const r = v.id
        ? await supabase.from('budgets').update({ amount: v.amount }).eq('id', v.id)
        : await supabase.from('budgets').insert({ environment: v.env, category_id: v.category_id, amount: v.amount })
      if (r.error) throw new Error(needSql(r.error.message))
      await done()
    },
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from('budgets').delete().eq('id', id)
      if (r.error) throw new Error(needSql(r.error.message))
      await done()
    },
  })
  return { save, remove }
}
