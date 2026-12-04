import { describe, expect, it } from 'vitest'
import type { Tx } from '../data/transactions'
import { safeCell, toCsv } from './csv'

const tx = (p: Partial<Tx>): Tx => ({
  id: '1', environment: 'PF', kind: 'despesa', description: 'Mercado', occurred_on: '2026-12-03', due_on: null, settled_on: null, status: 'pago', notes: null,
  payment_method_id: null, payment_method: 'Pix', transfer_group_id: null, amount: 1234.5, account_id: 'a', account_name: 'Conta corrente',
  from_account_id: null, from_account_name: null, to_account_id: null, to_account_name: null, category_id: 'c', category_name: 'Mercado',
  category_parent_id: 'p', category_parent_name: 'Alimentação', ...p,
})

describe('csv', () => {
  it('começa com BOM, usa ; e vírgula decimal, data DD/MM/AAAA', () => {
    const out = toCsv([tx({})])
    expect(out.charCodeAt(0)).toBe(0xfeff)
    const [head, line] = out.slice(1).split('\r\n')
    expect(head.startsWith('Data;Ambiente;Tipo')).toBe(true)
    expect(line).toBe('03/12/2026;PF;Despesa;Mercado;Alimentação;Mercado;Conta corrente;Pix;Pago;;-1234,50;')
  })
  it('receita positiva, transferência mostra origem → destino', () => {
    expect(toCsv([tx({ kind: 'receita', amount: 10 })])).toContain(';10,00;')
    const t = toCsv([tx({ kind: 'transferencia', from_account_name: 'A', to_account_name: 'B' })])
    expect(t).toContain('A → B')
  })
  it('protege contra fórmula e escapa aspas e ponto e vírgula', () => {
    expect(safeCell('=SOMA(A1)')).toBe("'=SOMA(A1)")
    expect(safeCell('@cmd')).toBe("'@cmd")
    expect(safeCell('-1+1')).toBe("'-1+1")
    expect(safeCell('a;b')).toBe('"a;b"')
    expect(safeCell('diz "oi"')).toBe('"diz ""oi"""')
    expect(safeCell('linha1\nlinha2')).toBe('linha1 linha2')
  })
  it('descrição maliciosa não vira fórmula no arquivo', () => {
    expect(toCsv([tx({ description: '=HYPERLINK("http://x")' })])).toContain(`"'=HYPERLINK(""http://x"")"`)
  })
})
