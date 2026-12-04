import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { addMonths, buildPeriod, monthOf, todayBR, type CustomRange, type Period, type PeriodId } from '../lib/period'

type Value = {
  today: string
  period: Period
  setId: (id: PeriodId) => void
  custom: CustomRange
  setCustom: (c: CustomRange) => void
}

const Ctx = createContext<Value | null>(null)

// O período escolhido vale para o Painel e para os Lançamentos.
export function PeriodProvider({ children }: { children: ReactNode }) {
  const today = useMemo(() => todayBR(), [])
  const [id, setId] = useState<PeriodId>('m0')
  const [custom, setCustom] = useState<CustomRange>({ from: addMonths(monthOf(today), -2), to: monthOf(today) })
  const period = useMemo(() => buildPeriod(id, today, custom), [id, today, custom])
  const value = useMemo(() => ({ today, period, setId, custom, setCustom }), [today, period, custom])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function usePeriod(): Value {
  const v = useContext(Ctx)
  if (!v) throw new Error('usePeriod fora do PeriodProvider')
  return v
}
