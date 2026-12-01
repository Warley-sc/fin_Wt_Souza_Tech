import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

export type Env = 'PF' | 'PJ'
export type Balance = { account_id: string; environment: Env; name: string; kind: string; balance: number }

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
