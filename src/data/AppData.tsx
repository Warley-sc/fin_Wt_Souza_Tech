import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { cacheLook, lookClass, readCachedLook, type Look } from '../lib/look'
import { supabase } from '../lib/supabase'

type AppValue = {
  look: Look
  setLook: (patch: Partial<Look>) => void
  saveError: string
}

const Ctx = createContext<AppValue | null>(null)

type SettingsRow = { theme: Look['theme']; accent: Look['accent']; hide_values: boolean; alerts: boolean }

// Depois do login: cria as contas e categorias iniciais (uma vez só) e carrega as configurações.
export function AppDataProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const userId = session!.user.id
  const queryClient = useQueryClient()
  const [local, setLocal] = useState<Look | null>(null)
  const [saveError, setSaveError] = useState('')

  const boot = useQuery({
    queryKey: ['bootstrap', userId],
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      const first = await supabase.rpc('bootstrap_user')
      if (first.error) throw first.error
      const { data, error } = await supabase
        .from('settings')
        .select('theme, accent, hide_values, alerts')
        .maybeSingle<SettingsRow>()
      if (error) throw error
      if (!data) return null
      const fromServer: Look = { theme: data.theme, accent: data.accent, hide: data.hide_values, alerts: data.alerts }
      cacheLook(fromServer)
      return fromServer
    },
  })

  // Vale o que você mudou agora; senão o que está salvo na nuvem; senão o último visual usado neste aparelho.
  const look: Look = local ?? boot.data ?? readCachedLook()

  const setLook = useCallback(
    (patch: Partial<Look>) => {
      const next = { ...look, ...patch }
      setLocal(next)
      cacheLook(next)
      setSaveError('')
      supabase
        .from('settings')
        .update({ theme: next.theme, accent: next.accent, hide_values: next.hide, alerts: next.alerts })
        .eq('owner_id', userId)
        .then(({ error }) => {
          if (error) setSaveError('A mudança vale neste aparelho, mas não foi salva na nuvem.')
        })
    },
    [look, userId],
  )

  const value = useMemo(() => ({ look, setLook, saveError }), [look, setLook, saveError])

  if (boot.isPending) {
    return <Status text="Carregando seus dados…" />
  }
  if (boot.isError) {
    return (
      <Status
        text="Não consegui preparar o banco de dados."
        detail={
          (boot.error as Error).message.includes('bootstrap_user')
            ? 'A função inicial não existe. Rode o arquivo de migração no SQL Editor do Supabase.'
            : (boot.error as Error).message
        }
        retry={() => queryClient.resetQueries({ queryKey: ['bootstrap', userId] })}
      />
    )
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

function Status({ text, detail, retry }: { text: string; detail?: string; retry?: () => void }) {
  return (
    <div className={lookClass(readCachedLook())}>
      <div className="center">
        <h1 className="brand">
          WT <span>finanças</span>
        </h1>
        <div className="card" role="status">
          <strong>{text}</strong>
          {detail && <p className="mut err">{detail}</p>}
          {retry && (
            <button className="btn on primary" onClick={retry}>
              Tentar de novo
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function useApp(): AppValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp fora do AppDataProvider')
  return v
}
