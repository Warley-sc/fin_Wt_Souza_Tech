// Backup completo em um arquivo JSON e a conferência dele antes de restaurar.
// A conferência refaz as contas sozinha: lançamentos que somam zero e saldo de cada conta igual ao registrado.
export const BACKUP_TABLES = [
  'settings', 'payment_methods', 'accounts', 'categories', 'transactions', 'entries', 'attachments', 'budgets',
  'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals', 'recurrences',
] as const
export type BackupTable = (typeof BACKUP_TABLES)[number]

export const TABLE_LABEL: Record<BackupTable, string> = {
  settings: 'Configurações', payment_methods: 'Meios de pagamento', accounts: 'Contas e cartões', categories: 'Categorias', transactions: 'Lançamentos',
  entries: 'Partidas do livro-razão', attachments: 'Comprovantes (dados)', budgets: 'Orçamentos', installments: 'Parcelas', securities: 'Ativos',
  security_ops: 'Compras e vendas de ativos', quotes: 'Cotações', distributions: 'Rendimentos', net_worth_snapshots: 'Fotos do patrimônio',
  assets: 'Bens', asset_events: 'Manutenção de bens', goals: 'Metas', recurrences: 'Recorrências',
}

type Row = Record<string, unknown>
export type Backup = {
  app: 'wt-financas'
  format: 1
  created_at: string
  tables: Record<BackupTable, Row[]>
  checks: { counts: Record<string, number>; balances: Record<string, number> }
}

const cents = (v: unknown) => Math.round(Number(v) * 100)

export function buildBackup(tables: Record<BackupTable, Row[]>, balances: Record<string, number>, now: string): Backup {
  const counts: Record<string, number> = {}
  for (const t of BACKUP_TABLES) counts[t] = tables[t].length
  return { app: 'wt-financas', format: 1, created_at: now, tables, checks: { counts, balances } }
}

export type Validation = { ok: boolean; errors: string[]; counts: Record<string, number>; createdAt: string | null }

export function validateBackup(data: unknown): Validation {
  const errors: string[] = []
  const counts: Record<string, number> = {}
  const d = data as Partial<Backup> | null
  if (!d || typeof d !== 'object' || d.app !== 'wt-financas' || d.format !== 1) {
    return { ok: false, errors: ['Este arquivo não é um backup do WT finanças.'], counts, createdAt: null }
  }
  const tables = (d.tables ?? {}) as Record<string, unknown>
  // backups feitos antes das recorrências não têm essa tabela: vale como vazia
  if (tables.recurrences === undefined) {
    tables.recurrences = []
    if (d.checks?.counts) d.checks.counts.recurrences = 0
  }
  for (const t of BACKUP_TABLES) {
    if (!Array.isArray(tables[t])) errors.push(`Falta a tabela “${TABLE_LABEL[t]}”.`)
    else counts[t] = (tables[t] as unknown[]).length
  }
  if (errors.length) return { ok: false, errors, counts, createdAt: d.created_at ?? null }

  const rows = (t: BackupTable) => tables[t] as Row[]
  for (const t of BACKUP_TABLES) {
    const expected = d.checks?.counts?.[t]
    if (expected !== counts[t]) errors.push(`“${TABLE_LABEL[t]}”: o arquivo tem ${counts[t]} linhas, mas o registro diz ${expected ?? 'nada'}.`)
  }

  // lançamentos: cada um soma zero
  const status = new Map<string, unknown>(rows('transactions').map((t) => [String(t.id), t.status]))
  const sums = new Map<string, number>()
  const byAccount = new Map<string, number>()
  let orphan = 0
  for (const e of rows('entries')) {
    const tx = String(e.transaction_id)
    if (!status.has(tx)) { orphan += 1; continue }
    sums.set(tx, (sums.get(tx) ?? 0) + cents(e.amount))
    if (status.get(tx) === 'pago') byAccount.set(String(e.account_id), (byAccount.get(String(e.account_id)) ?? 0) + cents(e.amount))
  }
  if (orphan) errors.push(`${orphan} partidas apontam para lançamentos que não estão no arquivo.`)
  const unbalanced = [...sums.values()].filter((s) => s !== 0).length
  if (unbalanced) errors.push(`${unbalanced} lançamentos não somam zero.`)
  const noEntries = [...status.keys()].filter((id) => !sums.has(id)).length
  if (noEntries) errors.push(`${noEntries} lançamentos sem partidas.`)

  // saldos: refeitos a partir das partidas, iguais aos registrados no backup
  const saved = d.checks?.balances ?? {}
  const accounts = new Map(rows('accounts').map((a) => [String(a.id), String(a.name)]))
  const wrong: string[] = []
  for (const [id, name] of accounts) {
    if (cents(saved[id] ?? NaN) !== (byAccount.get(id) ?? 0)) wrong.push(name)
  }
  if (wrong.length) errors.push(`O saldo não confere nas contas: ${wrong.join(', ')}.`)

  return { ok: errors.length === 0, errors, counts, createdAt: d.created_at ?? null }
}
