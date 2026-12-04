import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Env } from './balances'

export type Category = { id: string; environment: Env; name: string; kind: 'despesa' | 'receita'; parent_id: string | null; active: boolean }
export type PaymentMethod = { id: string; name: string; class: string; active: boolean }

export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Category[]> => {
      const { data, error } = await supabase.from('categories').select('id, environment, name, kind, parent_id, active').order('name')
      if (error) throw error
      return (data ?? []) as Category[]
    },
  })
}

export function usePaymentMethods() {
  return useQuery({
    queryKey: ['payment_methods'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<PaymentMethod[]> => {
      const { data, error } = await supabase.from('payment_methods').select('id, name, class, active').order('name')
      if (error) throw error
      return (data ?? []) as PaymentMethod[]
    },
  })
}

// ---------- edição de categorias ----------
export function categoryError(message: string): string {
  if (/foreign key|violates/i.test(message)) return 'Esta categoria tem lançamentos ou subcategorias, então não dá para apagar. Desative: ela some das listas novas, mas o histórico fica.'
  if (/duplicate key|categories_unique_name/i.test(message)) return 'Já existe uma categoria com esse nome aqui.'
  if (/Failed to fetch|NetworkError/i.test(message)) return 'Sem conexão com o Supabase. Confira a internet e tente de novo.'
  if (/does not exist|schema cache|Could not find/i.test(message)) return 'Falta rodar o SQL 20261204000001_fase2_orcamentos.sql no Supabase (SQL Editor).'
  return message
}

export function useCategoryActions() {
  const qc = useQueryClient()
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['categories'] }), qc.invalidateQueries({ queryKey: ['budgets'] })])
  const wrap = async (call: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await call
    if (error) throw new Error(categoryError(error.message))
    await refresh()
  }
  const add = useMutation({
    mutationFn: (v: { environment: Env; name: string; kind: 'despesa' | 'receita'; parent_id: string | null }) =>
      wrap(supabase.from('categories').insert({ environment: v.environment, name: v.name.trim(), kind: v.kind, parent_id: v.parent_id })),
  })
  const rename = useMutation({ mutationFn: (v: { id: string; name: string }) => wrap(supabase.from('categories').update({ name: v.name.trim() }).eq('id', v.id)) })
  const setActive = useMutation({ mutationFn: (v: { id: string; active: boolean }) => wrap(supabase.from('categories').update({ active: v.active }).eq('id', v.id)) })
  const remove = useMutation({ mutationFn: (id: string) => wrap(supabase.from('categories').delete().eq('id', id)) })
  return { add, rename, setActive, remove }
}
