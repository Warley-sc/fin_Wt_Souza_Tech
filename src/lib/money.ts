// Dinheiro em reais, no padrão do protótipo: "R$ 1.234,56" e "− R$ 10,00".
export function formatBRL(value: number | string): string {
  const cents = Math.round(Number(value) * 100)
  const abs = Math.abs(cents)
  const reais = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const centavos = String(abs % 100).padStart(2, '0')
  return `${cents < 0 ? '− ' : ''}R$ ${reais},${centavos}`
}

// Soma em centavos inteiros para não acumular erro de ponto flutuante.
export function sumBRL(values: Array<number | string>): number {
  return values.reduce<number>((total, v) => total + Math.round(Number(v) * 100), 0) / 100
}

// "1.500,00", "150" ou "150,5" -> centavos inteiros. Texto inválido -> null.
export function parseBRL(text: string): number | null {
  const t = text.trim()
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100)
}

// centavos -> "150.00" (formato que o banco recebe)
export const centsToNumeric = (cents: number): string => (cents / 100).toFixed(2)

// valor do banco -> texto para o campo de digitação ("1500,00")
export const toInputText = (value: number | string): string => Number(value).toFixed(2).replace('.', ',')
