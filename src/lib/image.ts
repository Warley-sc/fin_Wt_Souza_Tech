// Prepara o comprovante antes de enviar: PNG/JPEG são reduzidos; PDF vai como está (até 2 MB).
export const MAX_BYTES = 2 * 1024 * 1024
export const MAX_SIDE = 1600
export const ACCEPT = 'image/png,image/jpeg,application/pdf'

export function fitSize(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

export type Prepared = { blob: Blob; name: string; mime: 'image/jpeg' | 'application/pdf' }

const baseName = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || 'comprovante'

export function checkType(file: { type: string; size: number; name: string }): string | null {
  if (file.type === 'application/pdf') return file.size > MAX_BYTES ? `"${file.name}": o PDF passa de 2 MB. Reduza o arquivo e tente de novo.` : null
  if (file.type === 'image/png' || file.type === 'image/jpeg') return null
  return `"${file.name}": só aceito foto PNG, JPEG ou PDF.`
}

async function shrinkImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const { w, h } = fitSize(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Não consegui preparar a imagem.')
  ctx.fillStyle = '#ffffff' // PNG com fundo transparente
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  for (const q of [0.82, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', q))
    if (blob && blob.size <= MAX_BYTES) return blob
  }
  throw new Error('A imagem continua grande demais depois de reduzir.')
}

export async function prepareFile(file: File): Promise<Prepared> {
  const problem = checkType(file)
  if (problem) throw new Error(problem)
  if (file.type === 'application/pdf') return { blob: file, name: `${baseName(file.name)}.pdf`, mime: 'application/pdf' }
  try {
    return { blob: await shrinkImage(file), name: `${baseName(file.name)}.jpg`, mime: 'image/jpeg' }
  } catch (e) {
    throw new Error(`"${file.name}": ${(e as Error).message || 'não consegui ler a imagem.'}`)
  }
}
