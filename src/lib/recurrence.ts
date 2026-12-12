import { addMonthsKeepDay } from './cards'

export type Frequency = 'semanal' | 'mensal' | 'anual'
export const FREQ_LABEL: Record<Frequency, string> = { semanal: 'toda semana', mensal: 'todo mês', anual: 'todo ano' }

const addDays = (ymd: string, n: number) => {
  const t = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n))
  return t.toISOString().slice(0, 10)
}

// Mesma regra do banco: a n-ésima data sempre conta a partir do início (dia 31 vira fim do mês, sem acumular erro).
export function occurrenceDate(start: string, freq: Frequency, n: number): string {
  if (freq === 'semanal') return addDays(start, n * 7)
  return addMonthsKeepDay(start, freq === 'mensal' ? n : n * 12)
}

// Próxima data prevista depois do que já foi gerado; null se a série acabou.
export function nextDate(start: string, freq: Frequency, generated: number, endOn: string | null): string | null {
  const d = occurrenceDate(start, freq, generated)
  return endOn && d > endOn ? null : d
}
