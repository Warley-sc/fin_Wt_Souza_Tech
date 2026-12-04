// Exportação para planilha (Excel, Google Planilhas): UTF-8 com BOM, ";" e vírgula decimal.
import type { Tx } from '../data/transactions'

// Texto que começa com = + - @ vira fórmula na planilha. O apóstrofo evita isso.
export function safeCell(text: string): string {
  const t = text.replace(/\r?\n/g, ' ')
  const guarded = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t
  return /[";]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

const br = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '')
const money = (n: number) => n.toFixed(2).replace('.', ',')

const KIND: Record<Tx['kind'], string> = { receita: 'Receita', despesa: 'Despesa', transferencia: 'Transferência', ajuste: 'Ajuste' }

export const CSV_HEAD = ['Data', 'Ambiente', 'Tipo', 'Descrição', 'Categoria', 'Subcategoria', 'Conta', 'Meio de pagamento', 'Situação', 'Vencimento', 'Valor', 'Observações']

export function toCsv(rows: Tx[]): string {
  const lines = rows.map((t) => {
    const sign = t.kind === 'despesa' ? -1 : 1
    const conta = t.kind === 'transferencia' ? `${t.from_account_name ?? ''} → ${t.to_account_name ?? ''}` : (t.account_name ?? '')
    const cells = [
      br(t.occurred_on), t.environment, KIND[t.kind], t.description,
      t.category_parent_name ?? t.category_name ?? '', t.category_parent_name ? (t.category_name ?? '') : '',
      conta, t.payment_method ?? '', t.status === 'pago' ? 'Pago' : 'Pendente', br(t.due_on),
      money(sign * t.amount), t.notes ?? '',
    ]
    // o valor é número, não passa pela proteção de texto
    return cells.map((c, i) => (i === 10 ? c : safeCell(c))).join(';')
  })
  return '﻿' + [CSV_HEAD.join(';'), ...lines].join('\r\n') + '\r\n'
}

export function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
