import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Distribution, Position, SecurityKind } from '../lib/invest'
import { supabase } from '../lib/supabase'
import type { Env } from './balances'
import { friendlyError } from './transactions'

const needSql = (m: string) =>
  /schema cache|does not exist|Could not find/i.test(m)
    ? 'Falta rodar o SQL da Fase 4 no Supabase (SQL Editor): 20261209000001_fase4_investimentos.sql e 20261210000001_fase4_proventos.sql.'
    : /duplicate key|securities_owner_id_environment_name_key|accounts_owner_id_environment_name_key/i.test(m)
      ? 'Já existe um ativo ou conta com esse nome.'
      : /foreign key|violates/i.test(m)
        ? 'Este ativo já tem operações, então não pode ser apagado. Desative em vez de apagar.'
        : friendlyError(m)

const COLUMNS = 'id, environment, name, ticker, kind, account_id, account_name, active, quantity, avg_price, cost, last_price, quoted_on, has_quote, market_value'
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

// env null = PF e PJ juntos (Painel geral).
export function usePositions(env: Env | null) {
  return useQuery({
    queryKey: ['positions', env],
    queryFn: async (): Promise<Position[]> => {
      let q = supabase.from('security_positions').select(COLUMNS)
      if (env) q = q.eq('environment', env)
      const { data, error } = await q.order('name')
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map((r) => ({
        ...(r as unknown as Position), quantity: Number(r.quantity), avg_price: Number(r.avg_price), cost: Number(r.cost),
        last_price: num(r.last_price), market_value: Number(r.market_value),
      }))
    },
  })
}

export type Op = { id: string; kind: 'compra' | 'venda'; occurred_on: string; quantity: number; unit_price: number; fees: number; transaction_id: string }

export function useOps(securityId: string | undefined) {
  return useQuery({
    queryKey: ['ops', securityId],
    enabled: Boolean(securityId),
    queryFn: async (): Promise<Op[]> => {
      const { data, error } = await supabase.from('security_ops').select('id, kind, occurred_on, quantity, unit_price, fees, transaction_id').eq('security_id', securityId!)
        .order('occurred_on', { ascending: false }).order('seq', { ascending: false })
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map((o) => ({ ...(o as unknown as Op), quantity: Number(o.quantity), unit_price: Number(o.unit_price), fees: Number(o.fees) }))
    },
  })
}

export function useDistributions(env: Env) {
  return useQuery({
    queryKey: ['distributions', env],
    queryFn: async (): Promise<Distribution[]> => {
      const { data, error } = await supabase.from('distribution_list')
        .select('id, security_id, security_name, ticker, pay_date, per_share, quantity, total, status, transaction_id')
        .eq('environment', env).order('pay_date', { ascending: false }).limit(500)
      if (error) throw new Error(needSql(error.message))
      return (data ?? []).map((r) => ({ ...(r as unknown as Distribution), per_share: Number(r.per_share), quantity: Number(r.quantity), total: Number(r.total) }))
    },
  })
}

export function useInvestActions() {
  const qc = useQueryClient()
  const refresh = () => Promise.all(['positions', 'ops', 'distributions', 'balances', 'tx', 'report', 'upcoming'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  const fail = (e: { message: string } | null) => { if (e) throw new Error(needSql(e.message)) }

  const addInstitution = useMutation({
    mutationFn: async (v: { environment: Env; name: string }) => {
      fail((await supabase.from('accounts').insert({ environment: v.environment, name: v.name.trim(), kind: 'investimento' })).error)
      await refresh()
    },
  })
  const addSecurity = useMutation({
    mutationFn: async (v: { environment: Env; name: string; ticker: string; kind: SecurityKind; account_id: string }) => {
      fail((await supabase.from('securities').insert({ environment: v.environment, name: v.name.trim(), ticker: v.ticker.trim() || null, kind: v.kind, account_id: v.account_id })).error)
      await refresh()
    },
  })
  const setActive = useMutation({
    mutationFn: async (v: { id: string; active: boolean }) => {
      fail((await supabase.from('securities').update({ active: v.active }).eq('id', v.id)).error)
      await refresh()
    },
  })
  const saveOp = useMutation({
    mutationFn: async (v: { security_id: string; kind: 'compra' | 'venda'; occurred_on: string; quantity: string; unit_price: string; fees: string; cash_account_id: string }) => {
      fail((await supabase.rpc('save_investment_op', {
        p_security_id: v.security_id, p_kind: v.kind, p_occurred_on: v.occurred_on, p_quantity: v.quantity, p_unit_price: v.unit_price, p_fees: v.fees, p_cash_account_id: v.cash_account_id,
      })).error)
      await refresh()
    },
  })
  const undoOp = useMutation({
    mutationFn: async (transactionId: string) => {
      fail((await supabase.rpc('delete_transactions', { p_ids: [transactionId] })).error)
      await refresh()
    },
  })
  const setQuote = useMutation({
    mutationFn: async (v: { environment: Env; security_id: string; price: string; quoted_on: string }) => {
      fail((await supabase.from('quotes').upsert(
        { environment: v.environment, security_id: v.security_id, price: v.price, quoted_on: v.quoted_on }, { onConflict: 'security_id,quoted_on' })).error)
      await refresh()
    },
  })
  const saveDistribution = useMutation({
    mutationFn: async (v: { security_id: string; pay_date: string; per_share: string; quantity: string | null; cash_account_id: string; status: 'pago' | 'pendente' }) => {
      fail((await supabase.rpc('save_distribution', {
        p_security_id: v.security_id, p_pay_date: v.pay_date, p_per_share: v.per_share, p_quantity: v.quantity, p_cash_account_id: v.cash_account_id, p_status: v.status,
      })).error)
      await refresh()
    },
  })
  return { addInstitution, addSecurity, setActive, saveOp, undoOp, setQuote, saveDistribution }
}
