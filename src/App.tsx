import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { AppDataProvider } from './data/AppData'
import { PeriodProvider } from './data/PeriodContext'
import { configured } from './lib/supabase'
import { lookClass, readCachedLook } from './lib/look'
import { Shell } from './layout/Shell'
import { Login } from './pages/Login'
import { MfaChallenge } from './pages/MfaChallenge'
import { ScreenRouter } from './pages/Pages'

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } } })

function Gate() {
  const { status } = useAuth()
  if (status === 'loading') {
    return (
      <div className={lookClass(readCachedLook())}>
        <div className="center" role="status">
          Carregando…
        </div>
      </div>
    )
  }
  if (status === 'out') return <Login />
  if (status === 'mfa') return <MfaChallenge />
  return (
    <AppDataProvider>
      <PeriodProvider>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/:scope/:screen" element={<ScreenRouter />} />
            <Route path="*" element={<Navigate to="/pf/painel" replace />} />
          </Route>
        </Routes>
      </PeriodProvider>
    </AppDataProvider>
  )
}

function NotConfigured() {
  return (
    <div className={lookClass(readCachedLook())}>
      <div className="center">
        <h1 className="brand">
          WT <span>finanças</span>
        </h1>
        <div className="card" role="alert">
          <strong>Falta ligar o app ao Supabase.</strong>
          <p className="mut">
            Copie o arquivo <code>.env.example</code> para <code>.env</code> e preencha <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>. Depois reinicie com <code>npm run dev</code>. O passo a passo está no GUIA.md.
          </p>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  if (!configured) return <NotConfigured />
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Gate />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
