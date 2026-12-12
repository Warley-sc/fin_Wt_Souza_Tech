import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Asset } from '../lib/assets'
import { supabase } from '../lib/supabase'
import type { Env } from './balances'
import { friendlyError } from './transactions'

const needSql = (m: string) =>
  /schema cache|does not exist|Could not find/i.test(m) ? 'Falta rodar o SQL 20261212000001_fase5_bens.sql no Supabase (SQL Editor).' : friendlyError(m)

const COLUMNS = 'id, environment, name, category, serial_number, purchase_on, purchase_price, warranty_until, condition, resale_estimate, notes, status, sold_on, sold_price, transaction_id'
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const map = (r: Record<string, unknown>): Asset => ({ ...(r as unknown as Asset), purchase_price: Number(r.purchase_price), resale_estimate: num(r.resale_estimate), sold_price: num(r.sold_price) })

// env null = PF e PJ juntos.
export function useAssets(env: Env | null) {
  return useQuery({
    queryKey: ['assets', env],
    retry: false,
    queryFn: async (): Promise<Asset[]> => {
      let q = supabase.from('assets').select(COLUMNS)
      if (env) q = q.eq('environment', env)
      const { data, error } = await q.order('purchase_on', { ascending: false })
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map(map)
    },
  })
}

export type AssetEvent = { id: string; event_on: string; kind: 'manutencao' | 'observacao'; description: string; cost: number | null }
export function useAssetEvents(assetId: string | undefined) {
  return useQuery({
    queryKey: ['asset-events', assetId],
    enabled: Boolean(assetId),
    queryFn: async (): Promise<AssetEvent[]> => {
      const { data, error } = await supabase.from('asset_events').select('id, event_on, kind, description, cost').eq('asset_id', assetId!).order('event_on', { ascending: false })
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map((e) => ({ ...(e as unknown as AssetEvent), cost: num(e.cost) }))
    },
  })
}

export type NewAsset = {
  environment: Env; name: string; category: string; serial: string; purchase_on: string; price: string
  warranty_until: string; condition: string; resale: string | null; notes: string
  transaction_id: string | null; pay_account_id: string | null; category_id: string | null
}

export function useAssetActions() {
  const qc = useQueryClient()
  const refresh = () => Promise.all(['assets', 'asset-events', 'balances', 'tx', 'report', 'upcoming', 'snapshots'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  const fail = (e: { message: string } | null) => { if (e) throw new Error(needSql(e.message)) }

  const create = useMutation({
    mutationFn: async (v: NewAsset) => {
      fail((await supabase.rpc('save_asset', {
        p_environment: v.environment, p_name: v.name, p_category: v.category || null, p_serial: v.serial || null, p_purchase_on: v.purchase_on, p_price: v.price,
        p_warranty_until: v.warranty_until || null, p_condition: v.condition, p_resale: v.resale, p_notes: v.notes || null,
        p_transaction_id: v.transaction_id, p_pay_account_id: v.pay_account_id, p_category_id: v.category_id,
      })).error)
      await refresh()
    },
  })
  const update = useMutation({
    mutationFn: async (v: { id: string; warranty_until: string | null; condition: string; resale_estimate: string | null; notes: string | null }) => {
      const { id, ...rest } = v
      fail((await supabase.from('assets').update(rest).eq('id', id)).error)
      await refresh()
    },
  })
  const sell = useMutation({
    mutationFn: async (v: { id: string; sold_on: string; price: string; account_id: string | null }) => {
      fail((await supabase.rpc('sell_asset', { p_asset_id: v.id, p_sold_on: v.sold_on, p_price: v.price, p_account_id: v.account_id })).error)
      await refresh()
    },
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      fail((await supabase.from('assets').delete().eq('id', id)).error)
      await refresh()
    },
  })
  const addEvent = useMutation({
    mutationFn: async (v: { environment: Env; asset_id: string; event_on: string; kind: 'manutencao' | 'observacao'; description: string; cost: string | null }) => {
      fail((await supabase.from('asset_events').insert(v)).error)
      await refresh()
    },
  })
  const removeEvent = useMutation({
    mutationFn: async (id: string) => {
      fail((await supabase.from('asset_events').delete().eq('id', id)).error)
      await refresh()
    },
  })
  return { create, update, sell, remove, addEvent, removeEvent }
}

// Despesas recentes que ainda não estão ligadas a nenhum bem (para "ligar a uma despesa que já existe").
export function useLinkableExpenses(env: Env, enabled: boolean) {
  return useQuery({
    queryKey: ['linkable', env],
    enabled,
    queryFn: async () => {
      const [tx, linked] = await Promise.all([
        supabase.from('transaction_list').select('id, description, occurred_on, amount').eq('environment', env).eq('kind', 'despesa').order('occurred_on', { ascending: false }).limit(60),
        supabase.from('assets').select('transaction_id').not('transaction_id', 'is', null),
      ])
      if (tx.error) throw new Error(needSql(tx.error.message))
      const used = new Set((linked.data ?? []).map((r) => r.transaction_id as string))
      return (tx.data ?? []).filter((t) => !used.has(t.id as string)).map((t) => ({ id: t.id as string, description: t.description as string, occurred_on: t.occurred_on as string, amount: Number(t.amount) }))
    },
  })
}
