// Metas: quanto falta e quanto guardar por mês. Tudo é conta simples; o valor por mês é estimativa.
export type Goal = {
  id: string
  environment: 'PF' | 'PJ'
  name: string
  target_amount: number
  target_on: string | null
  account_id: string | null
  manual_amount: number
  active: boolean
}

// Meses inteiros entre hoje e a data, contando o mês atual; mínimo 1 (data neste mês ou depois do vencimento não divide por zero).
export function monthsLeft(today: string, targetOn: string): number {
  const m = (+targetOn.slice(0, 4) - +today.slice(0, 4)) * 12 + (+targetOn.slice(5, 7) - +today.slice(5, 7))
  return Math.max(1, m + (+targetOn.slice(8, 10) >= +today.slice(8, 10) ? 1 : 0))
}

export type GoalStatus = { saved: number; remaining: number; pct: number; done: boolean; late: boolean; monthly: number | null; months: number | null }

export function goalStatus(g: Goal, balance: number | null, today: string): GoalStatus {
  const saved = Math.round((g.account_id ? (balance ?? 0) : g.manual_amount) * 100) / 100
  const remaining = Math.max(0, Math.round((g.target_amount - saved) * 100) / 100)
  const done = remaining === 0
  const late = !done && g.target_on !== null && g.target_on < today
  const months = g.target_on && !done && !late ? monthsLeft(today, g.target_on) : null
  const monthly = months ? Math.ceil((remaining * 100) / months) / 100 : null
  return { saved, remaining, pct: Math.min(100, (saved / g.target_amount) * 100), done, late, monthly, months }
}
