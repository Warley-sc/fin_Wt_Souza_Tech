import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

type AuthValue = {
  status: 'loading' | 'out' | 'in'
  session: Session | null
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthValue | null>(null)

function friendly(code: string | undefined, status: number | undefined): string {
  if (code === 'invalid_credentials') return 'E-mail ou senha incorretos.'
  if (code === 'over_request_rate_limit' || status === 429) return 'Muitas tentativas. Espere um pouco e tente de novo.'
  if (code === 'email_not_confirmed') return 'Este e-mail ainda não foi confirmado no Supabase.'
  if (status === 0 || code === undefined) return 'Não consegui falar com o Supabase. Confira a internet e o endereço no arquivo .env.'
  return 'Não foi possível entrar. Tente de novo.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const queryClient = useQueryClient()

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? friendly(error.code, error.status) : null
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    queryClient.clear()
  }, [queryClient])

  const value = useMemo<AuthValue>(
    () => ({ status: loading ? 'loading' : session ? 'in' : 'out', session, signIn, signOut }),
    [loading, session, signIn, signOut],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth fora do AuthProvider')
  return v
}
