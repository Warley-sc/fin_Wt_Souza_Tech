import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Goal } from '../lib/goals'
import { supabase } from '../lib/supabase'
import type { Env } from './balances'
import { friendlyError } from './transactions'

const needSql = (m: string) =>
  /schema cache|does not exist|Could not find/i.test(m) ? 'Falta rodar o SQL 20261213000001_fase6_metas.sql no Supabase (SQL Editor).' : friendlyError(m)

export function useGoals(env: Env) {
  return useQuery({
    queryKey: ['goals', env],
    retry: false,
    queryFn: async (): Promise<Goal[]> => {
      const { data, error } = await supabase.from('goals').select('id, environment, name, target_amount, target_on, account_id, manual_amount, active').eq('environment', env).order('created_at')
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map((g) => ({ ...(g as unknown as Goal), target_amount: Number(g.target_amount), manual_amount: Number(g.manual_amount) }))
    },
  })
}

export function useGoalActions() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['goals'] })
  const fail = (e: { message: string } | null) => { if (e) throw new Error(needSql(e.message)) }
  const create = useMutation({
    mutationFn: async (v: { environment: Env; name: string; target_amount: string; target_on: string | null; account_id: string | null; manual_amount: string }) => {
      fail((await supabase.from('goals').insert(v)).error)
      await refresh()
    },
  })
  const patch = useMutation({
    mutationFn: async (v: { id: string; manual_amount?: string; active?: boolean }) => {
      const { id, ...rest } = v
      fail((await supabase.from('goals').update(rest).eq('id', id)).error)
      await refresh()
    },
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      fail((await supabase.from('goals').delete().eq('id', id)).error)
      await refresh()
    },
  })
  return { create, patch, remove }
}
