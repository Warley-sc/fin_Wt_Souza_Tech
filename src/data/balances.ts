import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

export type Env = 'PF' | 'PJ'
export type Balance = { account_id: string; environment: Env; name: string; kind: string; balance: number }
export type CardInfo = { id: string; environment: Env; name: string; closing_day: number | null; due_day: number | null; active: boolean }

// Contas que têm dinheiro, e contas que guardam dívida (saldo negativo = quanto falta pagar).
export const ASSET_KINDS = ['banco', 'poupanca', 'carteira', 'caixa', 'investimento']
// Dinheiro que dá para gastar. A conta de investimento guarda só o custo do que foi comprado.
export const CASH_KINDS = ['banco', 'poupanca', 'carteira', 'caixa']
export const DEBT_KINDS = ['cartao', 'a_pagar', 'emprestimo']

// Saldos calculados no banco, a partir das partidas. As contas internas do livro-razão ficam de fora.
export function useBalances() {
  return useQuery({
    queryKey: ['balances'],
    queryFn: async (): Promise<Balance[]> => {
      const { data, error } = await supabase
        .from('account_balances')
        .select('account_id, environment, name, kind, balance')
        .neq('kind', 'interna')
        .order('name')
      if (error) throw error
      return (data ?? []) as Balance[]
    },
  })
}
