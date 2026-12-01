export type Scope = 'pf' | 'pj' | 'geral'

export const ENV_SCREENS: Array<[string, string]> = [
  ['painel', 'Painel'],
  ['lancamentos', 'Lançamentos'],
  ['historico', 'Histórico'],
  ['comprovantes', 'Comprovantes'],
  ['contas', 'Contas e cartões'],
  ['dividas', 'Dívidas'],
  ['investimentos', 'Investimentos'],
]

export const GENERAL_SCREENS: Array<[string, string]> = [
  ['consolidado', 'Visão consolidada'],
  ['historico', 'Histórico geral'],
  ['comparar', 'Comparar PF x CNPJ'],
  ['uso', 'Uso e backup'],
  ['config', 'Configurações'],
]

// Em qual fase do plano cada tela chega.
export const PHASE: Record<string, string> = {
  lancamentos: 'fase 2',
  historico: 'fase 2',
  comprovantes: 'fase 2',
  dividas: 'fase 3',
  investimentos: 'fase 4',
  comparar: 'fase 6',
  uso: 'fase 7',
}

export const SCOPE_LABEL: Record<Scope, string> = { pf: 'Pessoa Física', pj: 'Pessoa Jurídica', geral: 'Geral' }

export function screenTitle(scope: Scope, screen: string): string | null {
  const list = scope === 'geral' ? GENERAL_SCREENS : ENV_SCREENS
  return list.find(([id]) => id === screen)?.[1] ?? null
}
