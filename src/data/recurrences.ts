import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Frequency } from '../lib/recurrence'
import { todayBR } from '../lib/period'
import { supabase } from '../lib/supabase'
import type { Env } from './balances'
import { friendlyError } from './transactions'

export type Recurrence = {
  id: string; environment: Env; kind: 'receita' | 'despesa'; description: string; amount: number; account_id: string; category_id: string | null
  frequency: Frequency; start_on: string; end_on: string | null; generated_count: number; active: boolean
}

const needSql = (m: string) =>
  /schema cache|does not exist|Could not find/i.test(m) ? 'Falta rodar o SQL 20261215000001_fase8_recorrencias.sql no Supabase (SQL Editor).' : friendlyError(m)

// Todas as chaves que mudam quando nascem lançamentos novos.
const AFFECTED = ['recurrences', 'tx', 'upcoming', 'report', 'balances', 'installments']

let doneOn = ''
// Ao abrir o Painel, cria os lançamentos pendentes que faltam (uma vez por dia por abertura do app).
// Sem o SQL rodado, não faz nada.
export function useDailyRecurrences(ready: boolean) {
  const qc = useQueryClient()
  useEffect(() => {
    const day = todayBR()
    if (!ready || doneOn === day) return
    doneOn = day
    void supabase.rpc('generate_recurrences').then(({ data, error }) => {
      if (error) doneOn = ''
      else if (Number(data) > 0) for (const k of AFFECTED) void qc.invalidateQueries({ queryKey: [k] })
    })
  }, [ready, qc])
}

export function useRecurrences(env: Env) {
  return useQuery({
    queryKey: ['recurrences', env],
    retry: false,
    queryFn: async (): Promise<Recurrence[]> => {
      const { data, error } = await supabase.from('recurrences')
        .select('id, environment, kind, description, amount, account_id, category_id, frequency, start_on, end_on, generated_count, active').eq('environment', env).order('created_at')
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map((r) => ({ ...(r as unknown as Recurrence), amount: Number(r.amount) }))
    },
  })
}

export function useRecurrenceActions() {
  const qc = useQueryClient()
  const refresh = () => Promise.all(AFFECTED.map((k) => qc.invalidateQueries({ queryKey: [k] })))
  const fail = (e: { message: string } | null) => { if (e) throw new Error(needSql(e.message)) }
  const create = useMutation({
    mutationFn: async (v: { environment: Env; kind: 'receita' | 'despesa'; description: string; amount: string; account_id: string; category_id: string | null; frequency: Frequency; start_on: string; end_on: string | null }) => {
      fail((await supabase.rpc('save_recurrence', {
        p_environment: v.environment, p_kind: v.kind, p_description: v.description, p_amount: v.amount, p_account_id: v.account_id,
        p_category_id: v.category_id, p_frequency: v.frequency, p_start_on: v.start_on, p_end_on: v.end_on,
      })).error)
      await refresh()
    },
  })
  const patch = useMutation({
    mutationFn: async (v: { id: string; amount?: string; active?: boolean }) => {
      const { id, ...rest } = v
      fail((await supabase.from('recurrences').update(rest).eq('id', id)).error)
      if (rest.active) fail((await supabase.rpc('generate_recurrences')).error) // reativada: cria o que faltar
      await refresh()
    },
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      fail((await supabase.from('recurrences').delete().eq('id', id)).error)
      await refresh()
    },
  })
  return { create, patch, remove }
}
