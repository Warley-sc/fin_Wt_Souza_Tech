import { lazy, Suspense } from 'react'
import { Navigate, useOutletContext } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useApp } from '../data/AppData'
import { ASSET_KINDS, useBalances, type Balance } from '../data/balances'
import { PeriodBar } from '../components/PeriodBar'
import { Painel } from './Painel'
import { ACCENTS } from '../lib/look'
import { formatBRL } from '../lib/money'
import { PHASE, SCOPE_LABEL, type Scope } from '../layout/nav'

const Bens = lazy(() => import('./Bens').then((m) => ({ default: m.Bens })))
const Calendario = lazy(() => import('./Calendario').then((m) => ({ default: m.Calendario })))
const Comparar = lazy(() => import('./Comparar').then((m) => ({ default: m.Comparar })))
const Metas = lazy(() => import('./Metas').then((m) => ({ default: m.Metas })))
const Recorrencias = lazy(() => import('./Recorrencias').then((m) => ({ default: m.Recorrencias })))
const Seguranca = lazy(() => import('./Seguranca').then((m) => ({ default: m.Seguranca })))
const Uso = lazy(() => import('./Uso').then((m) => ({ default: m.Uso })))
const Investimentos = lazy(() => import('./Investimentos').then((m) => ({ default: m.Investimentos })))
const Dividas = lazy(() => import('./Dividas').then((m) => ({ default: m.Dividas })))
const Cartoes = lazy(() => import('./Cartoes').then((m) => ({ default: m.Cartoes })))
const Categorias = lazy(() => import('./Categorias').then((m) => ({ default: m.Categorias })))
const Orcamentos = lazy(() => import('./Orcamentos').then((m) => ({ default: m.Orcamentos })))
const Comprovantes = lazy(() => import('./Comprovantes').then((m) => ({ default: m.Comprovantes })))
const Historico = lazy(() => import('./Historico').then((m) => ({ default: m.Historico })))
const Lancamentos = lazy(() => import('./Lancamentos').then((m) => ({ default: m.Lancamentos })))

type Ctx = { scope: Scope | null; screen: string; title: string | null }

function Header({ title, pill, period }: { title: string; pill: string; period: boolean }) {
  return (
    <header style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-end' }}>
      <div>
        <h1 style={{ margin: '0 0 6px', fontFamily: 'Sora, sans-serif', fontSize: 24 }}>{title}</h1>
        <span className="pill">{pill}</span>
      </div>
      {period && <PeriodBar />}
    </header>
  )
}

function PjNotice() {
  return (
    <div className="warn" role="note">
      A área PJ é um controle gerencial. Ela não substitui a contabilidade oficial.
    </div>
  )
}

function Soon({ phase }: { phase: string }) {
  return (
    <section className="card soon">
      <h2>Esta tela chega na {phase}</h2>
      <div className="mut">A base já está pronta: login, banco protegido e PF e CNPJ separados.</div>
    </section>
  )
}

function Accounts({ rows }: { rows: Balance[] }) {
  return (
    <section className="card">
      <h2>Contas e carteiras</h2>
      {rows.length === 0 && <div className="mut">Nenhuma conta cadastrada.</div>}
      {rows.map((a) => (
        <div className="row" key={a.account_id}>
          <span>{a.name}</span>
          <strong>{formatBRL(a.balance)}</strong>
        </div>
      ))}
      <div className="mut" style={{ marginTop: 12 }}>
        O saldo é sempre calculado pelo banco a partir dos lançamentos. O app não pede número, validade nem CVV de cartão.
      </div>
    </section>
  )
}

function Loaded({ children }: { children: (rows: Balance[]) => React.ReactNode }) {
  const q = useBalances()
  if (q.isPending) return <section className="card mut" role="status">Carregando…</section>
  if (q.isError) return <section className="card err" role="alert">Não consegui carregar as contas. Atualize a página e tente de novo.</section>
  return <>{children(q.data)}</>
}

function Config() {
  const { look, setLook, saveError } = useApp()
  const { session, signOut } = useAuth()
  const toggle = (label: string, on: boolean, go: () => void) => (
    <div className="row">
      <span>{label}</span>
      <button className={`btn ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={go}>
        {on ? 'Ligado' : 'Desligado'}
      </button>
    </div>
  )
  return (
    <>
      <section className="card">
        <h2>Aparência e privacidade</h2>
        {toggle('Tema escuro', look.theme === 'dark', () => setLook({ theme: look.theme === 'dark' ? 'light' : 'dark' }))}
        {toggle('Esconder valores na tela', look.hide, () => setLook({ hide: !look.hide }))}
        {toggle('Alertas de vencimento', look.alerts, () => setLook({ alerts: !look.alerts }))}
        <div className="row">
          <span>Cores do app</span>
          <div className="chips">
            {ACCENTS.map((a) => (
              <button key={a.id} className={`btn ${look.accent === a.id ? 'on' : ''}`} aria-pressed={look.accent === a.id} onClick={() => setLook({ accent: a.id })}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
        {saveError && (
          <div role="alert" className="err" style={{ marginTop: 12 }}>
            {saveError}
          </div>
        )}
      </section>
      <section className="card">
        <h2>Sua conta</h2>
        <div className="row">
          <span>Entrou como</span>
          <strong>{session?.user.email}</strong>
        </div>
        <div className="mut" style={{ marginTop: 12 }}>
          Cadastro público desligado: só o usuário criado por você no Supabase entra.
        </div>
        <button className="btn" style={{ marginTop: 14 }} onClick={() => void signOut()}>
          Sair deste aparelho
        </button>
      </section>
      <Seguranca />
    </>
  )
}

export function ScreenRouter() {
  const { scope, screen, title } = useOutletContext<Ctx>()
  if (!scope || !title) return <NotFound />

  const pill = scope === 'geral' ? (screen === 'consolidado' ? 'PF + PJ' : 'Geral') : SCOPE_LABEL[scope]
  let body: React.ReactNode
  let period = false
  if (scope === 'geral') {
    period = screen === 'consolidado' || screen === 'comparar'
    body = screen === 'consolidado' ? <Painel env={null} /> : screen === 'config' ? <Config /> : screen === 'historico' ? <Historico env={null} /> : screen === 'comparar' ? <Comparar /> : screen === 'uso' ? <Uso /> : <Soon phase={PHASE[screen]} />
  } else {
    const env = scope === 'pf' ? 'PF' : 'PJ'
    period = screen === 'painel'
    const content =
      screen === 'painel' ? (
        <Painel env={env} />
      ) : screen === 'lancamentos' ? (
        <Lancamentos env={env} />
      ) : screen === 'historico' ? (
        <Historico env={env} />
      ) : screen === 'comprovantes' ? (
        <Comprovantes env={env} />
      ) : screen === 'orcamentos' ? (
        <Orcamentos env={env} />
      ) : screen === 'categorias' ? (
        <Categorias env={env} />
      ) : screen === 'cartoes' ? (
        <Cartoes env={env} />
      ) : screen === 'dividas' ? (
        <Dividas env={env} />
      ) : screen === 'investimentos' ? (
        <Investimentos env={env} />
      ) : screen === 'recorrencias' ? (
        <Recorrencias env={env} />
      ) : screen === 'metas' ? (
        <Metas env={env} />
      ) : screen === 'calendario' ? (
        <Calendario env={env} />
      ) : screen === 'bens' ? (
        <Bens env={env} />
      ) : screen === 'contas' ? (
        <Loaded>{(rows) => <Accounts rows={rows.filter((r) => r.environment === env && ASSET_KINDS.includes(r.kind))} />}</Loaded>
      ) : (
        <Soon phase={PHASE[screen]} />
      )
    body = (
      <>
        {env === 'PJ' && <PjNotice />}
        {content}
      </>
    )
  }
  return (
    <div className="page">
      <Header title={screen === 'consolidado' ? 'Visão consolidada' : title} pill={pill} period={period} />
      <Suspense fallback={<div className="mut" role="status">Carregando…</div>}>{body}</Suspense>
    </div>
  )
}

export function NotFound() {
  return <Navigate to="/pf/painel" replace />
}
