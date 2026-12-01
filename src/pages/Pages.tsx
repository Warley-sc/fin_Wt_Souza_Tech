import { Navigate, useOutletContext } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useApp } from '../data/AppData'
import { useBalances, type Balance } from '../data/balances'
import { ACCENTS } from '../lib/look'
import { formatBRL, sumBRL } from '../lib/money'
import { PHASE, SCOPE_LABEL, type Scope } from '../layout/nav'

type Ctx = { scope: Scope | null; screen: string; title: string | null }

function Header({ title, pill }: { title: string; pill: string }) {
  return (
    <header style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-end' }}>
      <div>
        <h1 style={{ margin: '0 0 6px', fontFamily: 'Sora, sans-serif', fontSize: 24 }}>{title}</h1>
        <span className="pill">{pill}</span>
      </div>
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

function Painel({ env }: { env: 'PF' | 'PJ' }) {
  return (
    <>
      {env === 'PJ' && <PjNotice />}
      <Loaded>
        {(all) => {
          const rows = all.filter((a) => a.environment === env)
          return (
            <>
              <section className="hero">
                <div style={{ color: '#F4F4F5' }}>Saldo nas contas</div>
                <div className="val" style={{ fontFamily: 'Sora, sans-serif', fontSize: 36, fontWeight: 700 }}>
                  {formatBRL(sumBRL(rows.map((r) => r.balance)))}
                </div>
                <div style={{ color: '#F4F4F5' }}>Sem lançamentos ainda. O painel completo chega na fase 2.</div>
              </section>
              <Accounts rows={rows} />
            </>
          )
        }}
      </Loaded>
    </>
  )
}

function Consolidado() {
  return (
    <Loaded>
      {(rows) => {
        const pf = rows.filter((r) => r.environment === 'PF')
        const pj = rows.filter((r) => r.environment === 'PJ')
        return (
          <>
            <section className="hero">
              <div style={{ color: '#F4F4F5' }}>Saldo nas contas (PF + PJ)</div>
              <div className="val" style={{ fontFamily: 'Sora, sans-serif', fontSize: 36, fontWeight: 700 }}>
                {formatBRL(sumBRL(rows.map((r) => r.balance)))}
              </div>
            </section>
            <section className="grid">
              <div className="card" style={{ borderTop: '3px solid var(--c1)' }}>
                <div className="mut">Pessoa Física</div>
                <div className="big">{formatBRL(sumBRL(pf.map((r) => r.balance)))}</div>
              </div>
              <div className="card" style={{ borderTop: '3px solid var(--c2)' }}>
                <div className="mut">Pessoa Jurídica</div>
                <div className="big">{formatBRL(sumBRL(pj.map((r) => r.balance)))}</div>
              </div>
            </section>
          </>
        )
      }}
    </Loaded>
  )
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
    </>
  )
}

export function ScreenRouter() {
  const { scope, screen, title } = useOutletContext<Ctx>()
  if (!scope || !title) return <NotFound />

  const pill = scope === 'geral' ? (screen === 'consolidado' ? 'PF + PJ' : 'Geral') : SCOPE_LABEL[scope]
  let body: React.ReactNode
  if (scope === 'geral') {
    body = screen === 'consolidado' ? <Consolidado /> : screen === 'config' ? <Config /> : <Soon phase={PHASE[screen]} />
  } else {
    const env = scope === 'pf' ? 'PF' : 'PJ'
    body =
      screen === 'painel' ? (
        <Painel env={env} />
      ) : screen === 'contas' ? (
        <>
          {env === 'PJ' && <PjNotice />}
          <Loaded>{(rows) => <Accounts rows={rows.filter((r) => r.environment === env)} />}</Loaded>
        </>
      ) : (
        <>
          {env === 'PJ' && <PjNotice />}
          <Soon phase={PHASE[screen]} />
        </>
      )
  }
  return (
    <div className="page">
      <Header title={screen === 'consolidado' ? 'Visão consolidada' : title} pill={pill} />
      {body}
    </div>
  )
}

export function NotFound() {
  return <Navigate to="/pf/painel" replace />
}
