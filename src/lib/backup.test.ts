import { describe, expect, it } from 'vitest'
import { BACKUP_TABLES, buildBackup, validateBackup, type Backup, type BackupTable } from './backup'

function sample(): Backup {
  const t = Object.fromEntries(BACKUP_TABLES.map((n) => [n, []])) as unknown as Record<BackupTable, Record<string, unknown>[]>
  t.accounts = [{ id: 'a1', name: 'Conta' }, { id: 'a2', name: 'Receitas' }]
  t.transactions = [{ id: 't1', status: 'pago' }, { id: 't2', status: 'pendente' }]
  t.entries = [
    { id: 'e1', transaction_id: 't1', account_id: 'a1', amount: 100.1 }, { id: 'e2', transaction_id: 't1', account_id: 'a2', amount: -100.1 },
    { id: 'e3', transaction_id: 't2', account_id: 'a1', amount: -30 }, { id: 'e4', transaction_id: 't2', account_id: 'a2', amount: 30 },
  ]
  return buildBackup(t, { a1: 100.1, a2: -100.1 }, '2026-12-12T10:00:00Z')
}
const clone = () => structuredClone(sample())

describe('validação do backup', () => {
  it('backup íntegro passa; lançamento pendente não entra no saldo', () => {
    const r = validateBackup(sample())
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
    expect(r.counts.entries).toBe(4)
  })
  it('backup antigo, sem a tabela de recorrências, continua válido', () => {
    const a = clone() as unknown as { tables: Record<string, unknown>; checks: { counts: Record<string, number> } }
    delete a.tables.recurrences; delete a.checks.counts.recurrences
    expect(validateBackup(a).ok).toBe(true)
  })
  it('recusa arquivo que não é do app', () => {
    expect(validateBackup({ app: 'outro' }).ok).toBe(false)
    expect(validateBackup(null).ok).toBe(false)
    expect(validateBackup('texto').ok).toBe(false)
  })
  it('falta de tabela e contagem diferente', () => {
    const a = clone() as unknown as { tables: Record<string, unknown> }
    delete a.tables.goals
    expect(validateBackup(a).errors[0]).toContain('Metas')
    const b = clone(); b.tables.entries.pop()
    expect(validateBackup(b).errors.join(' ')).toContain('Partidas do livro-razão')
  })
  it('lançamento que não soma zero, partida órfã e lançamento sem partidas', () => {
    const a = clone(); a.tables.entries[0].amount = 105
    expect(validateBackup(a).errors.join(' ')).toContain('não somam zero')
    const b = clone(); b.tables.entries[0].transaction_id = 'fantasma'
    expect(validateBackup(b).errors.join(' ')).toContain('apontam para lançamentos')
    const c = clone(); c.tables.transactions.push({ id: 't3', status: 'pago' }); c.checks.counts.transactions = 3
    expect(validateBackup(c).errors.join(' ')).toContain('sem partidas')
  })
  it('saldo registrado diferente do refeito', () => {
    const a = clone(); a.checks.balances.a1 = 100.2
    expect(validateBackup(a).errors.join(' ')).toContain('Conta')
    const b = clone(); delete b.checks.balances.a2
    expect(validateBackup(b).ok).toBe(false)
  })
})
