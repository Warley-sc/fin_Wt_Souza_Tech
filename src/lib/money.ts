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
