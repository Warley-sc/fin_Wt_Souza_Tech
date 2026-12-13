import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

type AuthValue = {
  status: 'loading' | 'out' | 'mfa' | 'in'
  session: Session | null
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  verifyMfa: (code: string) => Promise<string | null>
  refreshAal: () => Promise<void>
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
  const [needMfa, setNeedMfa] = useState(false)
  const [checkedUser, setCheckedUser] = useState<string | null>(null)
  const queryClient = useQueryClient()

  // Com 2FA ativado, a senha sozinha dá acesso "nível 1"; os dados só abrem no nível 2 (depois do código).
  // O app só abre depois de conferir o nível, para nenhuma tela buscar dados antes da hora.
  const refreshAal = useCallback(async () => {
    try {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      setNeedMfa(Boolean(data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2'))
    } catch {
      // se não deu para conferir, o app abre; quem protege os dados é o banco (sem o código, ele não devolve nada)
      setNeedMfa(false)
    }
    const { data: s } = await supabase.auth.getSession()
    setCheckedUser(s.session?.user.id ?? null)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      if (data.session) await refreshAal()
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (!next) { setNeedMfa(false); setCheckedUser(null); setLoading(false); return }
      // fora do callback, para não travar o cliente de autenticação
      setTimeout(() => void refreshAal().finally(() => setLoading(false)), 0)
    })
    return () => data.subscription.unsubscribe()
  }, [refreshAal])

  const verifyMfa = useCallback(async (code: string) => {
    const factors = await supabase.auth.mfa.listFactors()
    const factor = factors.data?.totp.find((f) => f.status === 'verified')
    if (!factor) return 'Nenhum autenticador encontrado. Entre de novo.'
    const ch = await supabase.auth.mfa.challenge({ factorId: factor.id })
    if (ch.error) return 'Não consegui pedir o código. Tente de novo.'
    const v = await supabase.auth.mfa.verify({ factorId: factor.id, challengeId: ch.data.id, code: code.trim() })
    if (v.error) return v.error.code === 'over_request_rate_limit' ? 'Muitas tentativas. Espere um pouco e tente de novo.' : 'Código incorreto ou vencido. Digite o código atual do app autenticador.'
    await refreshAal()
    return null
  }, [refreshAal])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? friendly(error.code, error.status) : null
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    queryClient.clear()
  }, [queryClient])

  const value = useMemo<AuthValue>(
    () => ({ status: loading || (session !== null && checkedUser !== session.user.id) ? 'loading' : !session ? 'out' : needMfa ? 'mfa' : 'in', session, signIn, signOut, verifyMfa, refreshAal }),
    [loading, session, needMfa, checkedUser, signIn, signOut, verifyMfa, refreshAal],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth fora do AuthProvider')
  return v
}
