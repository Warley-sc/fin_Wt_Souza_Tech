// Aparência: tema claro/escuro, cor, esconder valores. Fica guardada no
// aparelho para a tela de login já abrir com o seu visual.
export type Accent = 'rosa' | 'roxo' | 'azul' | 'verde'
export type Look = { theme: 'dark' | 'light'; accent: Accent; hide: boolean; alerts: boolean }

export const ACCENTS: Array<{ id: Accent; label: string }> = [
  { id: 'rosa', label: 'Rosa' },
  { id: 'roxo', label: 'Roxo' },
  { id: 'azul', label: 'Azul' },
  { id: 'verde', label: 'Verde' },
]

export const DEFAULT_LOOK: Look = { theme: 'dark', accent: 'rosa', hide: false, alerts: true }

const KEY = 'wt-financas:look'

export function readCachedLook(): Look {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_LOOK
    const v = JSON.parse(raw) as Partial<Look>
    return {
      theme: v.theme === 'light' ? 'light' : 'dark',
      accent: ACCENTS.some((a) => a.id === v.accent) ? (v.accent as Accent) : 'rosa',
      hide: v.hide === true,
      alerts: v.alerts !== false,
    }
  } catch {
    return DEFAULT_LOOK
  }
}

export function cacheLook(look: Look) {
  try {
    localStorage.setItem(KEY, JSON.stringify(look))
  } catch {
    /* sem armazenamento local: o app continua funcionando */
  }
}

// Classes do protótipo: "light", "hide" e a cor ("" = rosa).
export function lookClass(look: Look): string {
  return ['app', look.theme === 'light' ? 'light' : '', look.hide ? 'hide' : '', look.accent === 'rosa' ? '' : look.accent]
    .filter(Boolean)
    .join(' ')
}
