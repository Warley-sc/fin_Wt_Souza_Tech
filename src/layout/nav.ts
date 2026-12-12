export type Scope = 'pf' | 'pj' | 'geral'

export const ENV_SCREENS: Array<[string, string]> = [
  ['painel', 'Painel'],
  ['lancamentos', 'Lançamentos'],
  ['historico', 'Histórico'],
  ['comprovantes', 'Comprovantes'],
  ['orcamentos', 'Orçamentos'],
  ['categorias', 'Categorias'],
  ['contas', 'Contas e carteiras'],
  ['cartoes', 'Cartões e parcelas'],
  ['dividas', 'Dívidas'],
  ['investimentos', 'Investimentos'],
  ['bens', 'Compras e bens'],
  ['recorrencias', 'Contas fixas'],
  ['calendario', 'Calendário e projeção'],
  ['metas', 'Metas'],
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
}

export const SCOPE_LABEL: Record<Scope, string> = { pf: 'Pessoa Física', pj: 'Pessoa Jurídica', geral: 'Geral' }

export function screenTitle(scope: Scope, screen: string): string | null {
  const list = scope === 'geral' ? GENERAL_SCREENS : ENV_SCREENS
  return list.find(([id]) => id === screen)?.[1] ?? null
}
