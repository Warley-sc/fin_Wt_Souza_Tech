import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Snapshot } from '../lib/networth'
import { supabase } from '../lib/supabase'
import { todayBR } from '../lib/period'

let doneOn = '' // uma foto por dia por abertura do app

// Guarda a foto de hoje ao abrir o Painel. Se o SQL ainda não rodou, simplesmente não faz nada.
export function useDailySnapshot(ready: boolean) {
  const qc = useQueryClient()
  useEffect(() => {
    const day = todayBR()
    if (!ready || doneOn === day) return
    doneOn = day
    void supabase.rpc('take_net_worth_snapshot').then(({ error }) => {
      if (error) doneOn = '' // tenta de novo na próxima abertura
      else void qc.invalidateQueries({ queryKey: ['snapshots'] })
    })
  }, [ready, qc])
}

export function useSnapshots() {
  return useQuery({
    queryKey: ['snapshots'],
    retry: false,
    queryFn: async (): Promise<Snapshot[]> => {
      const { data, error } = await supabase.from('net_worth_snapshots').select('environment, snap_on, cash, invested, debt').order('snap_on')
      if (error) throw new Error(error.message)
      return (data ?? []).map((r) => ({ ...(r as unknown as Snapshot), cash: Number(r.cash), invested: Number(r.invested), debt: Number(r.debt) }))
    },
  })
}
