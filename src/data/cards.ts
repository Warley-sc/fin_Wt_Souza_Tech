import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Instalment } from '../lib/cards'
import { supabase } from '../lib/supabase'
import type { CardInfo, Env } from './balances'
import { friendlyError } from './transactions'

const needSql = (m: string) =>
  /schema cache|does not exist|Could not find/i.test(m)
    ? 'Falta rodar um SQL da fase 3 no Supabase (20261205000001 e 20261208000001, no SQL Editor).'
    : /duplicate key|accounts_owner_id_environment_name_key/i.test(m)
      ? 'Já existe uma conta ou cartão com esse nome.'
      : friendlyError(m)

const COLUMNS = 'id, environment, transaction_id, description, purchase_on, account_id, account_name, account_kind, number, total_count, due_on, amount, payment_transaction_id, paid_on, principal'
const fix = (rows: unknown[]) => (rows as Instalment[]).map((r) => ({ ...r, amount: Number(r.amount), principal: Number(r.principal) }))

export function useCards(env: Env) {
  return useQuery({
    queryKey: ['cards', env],
    queryFn: async (): Promise<CardInfo[]> => {
      const { data, error } = await supabase.from('accounts').select('id, environment, name, closing_day, due_day, active').eq('environment', env).eq('kind', 'cartao').order('name')
      if (error) throw new Error(needSql(error.message))
      return (data ?? []) as CardInfo[]
    },
  })
}

// Parcelas de um ambiente: abertas primeiro pelos vencimentos, e as pagas mais recentes.
export function useInstallments(env: Env) {
  return useQuery({
    queryKey: ['installments', env],
    queryFn: async (): Promise<Instalment[]> => {
      const { data, error } = await supabase.from('installment_list').select(COLUMNS).eq('environment', env).order('due_on').order('number').limit(1000)
      if (error) throw new Error(needSql(error.message))
      return fix(data ?? [])
    },
  })
}

// Parcelas de uma compra (detalhe do lançamento).
export function useTxInstallments(txId: string | undefined) {
  return useQuery({
    queryKey: ['installments', 'tx', txId],
    enabled: Boolean(txId),
    queryFn: async (): Promise<Instalment[]> => {
      const { data, error } = await supabase.from('installment_list').select(COLUMNS).eq('transaction_id', txId!).order('number')
      if (error) throw new Error(needSql(error.message))
      return fix(data ?? [])
    },
  })
}

export type PurchaseInput = {
  environment: Env
  description: string
  occurred_on: string
  amount: string
  installments: number
  account_id: string | null
  category_id: string | null
  payment_method_id: string | null
  first_due_on: string | null
  notes: string
}

export function useCardActions() {
  const qc = useQueryClient()
  const refresh = () => Promise.all(['installments', 'cards', 'tx', 'upcoming', 'report', 'balances'].map((k) => qc.invalidateQueries({ queryKey: [k] })))

  const purchase = useMutation({
    mutationFn: async (v: PurchaseInput) => {
      const { data, error } = await supabase.rpc('save_card_purchase', {
        p_environment: v.environment, p_description: v.description, p_occurred_on: v.occurred_on, p_amount: v.amount, p_installments: v.installments,
        p_account_id: v.account_id, p_category_id: v.category_id, p_payment_method_id: v.payment_method_id, p_first_due_on: v.first_due_on, p_notes: v.notes,
      })
      if (error) throw new Error(needSql(error.message))
      await refresh()
      return data as string
    },
  })
  const pay = useMutation({
    mutationFn: async (v: { ids: string[]; from: string; on: string }) => {
      const { error } = await supabase.rpc('pay_installments', { p_ids: v.ids, p_from_account_id: v.from, p_paid_on: v.on })
      if (error) throw new Error(needSql(error.message))
      await refresh()
    },
  })
  const createDebt = useMutation({
    mutationFn: async (v: { environment: Env; name: string; principal: string; installments: number; amount: string; first_due_on: string; received_on: string; into: string | null; notes: string }) => {
      const { error } = await supabase.rpc('create_debt', {
        p_environment: v.environment, p_name: v.name, p_principal: v.principal, p_installments: v.installments, p_installment_amount: v.amount,
        p_first_due_on: v.first_due_on, p_received_on: v.received_on, p_into_account_id: v.into, p_notes: v.notes,
      })
      if (error) throw new Error(needSql(error.message))
      await refresh()
    },
  })
  const addCard = useMutation({
    mutationFn: async (v: { environment: Env; name: string; closing_day: number; due_day: number }) => {
      const { error } = await supabase.from('accounts').insert({ environment: v.environment, name: v.name.trim(), kind: 'cartao', closing_day: v.closing_day, due_day: v.due_day })
      if (error) throw new Error(needSql(error.message))
      await refresh()
    },
  })
  const updateCard = useMutation({
    mutationFn: async (v: { id: string; closing_day?: number; due_day?: number; active?: boolean }) => {
      const { id, ...patch } = v
      const { error } = await supabase.from('accounts').update(patch).eq('id', id)
      if (error) throw new Error(needSql(error.message))
      await refresh()
    },
  })
  return { purchase, pay, createDebt, addCard, updateCard }
}
