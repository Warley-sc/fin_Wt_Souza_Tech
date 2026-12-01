import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useApp } from '../data/AppData'
import { lookClass } from '../lib/look'
import { BuildingIcon, GridIcon, PersonIcon } from './Icons'
import { ENV_SCREENS, GENERAL_SCREENS, screenTitle, type Scope } from './nav'

function parse(pathname: string): { scope: Scope | null; screen: string } {
  const [scope, screen] = pathname.split('/').filter(Boolean)
  return { scope: scope === 'pf' || scope === 'pj' || scope === 'geral' ? scope : null, screen: screen ?? '' }
}

export function Shell() {
  const { look, setLook } = useApp()
  const { signOut } = useAuth()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const { scope, screen } = parse(pathname)
  const env: 'pf' | 'pj' = scope === 'pj' ? 'pj' : 'pf'
  const close = () => setOpen(false)

  const section = (tone: string, icon: React.ReactNode, label: string, base: string, items: Array<[string, string]>) => (
    <div className="sect" style={{ ['--tone' as string]: tone }}>
      <div className="group">
        <span className="badge">{icon}</span>
        {label}
      </div>
      {items.map(([id, name]) => (
        <NavLink key={id} to={`/${base}/${id}`} className={({ isActive }) => `nav ${isActive ? 'sel' : ''}`} onClick={close}>
          {name}
        </NavLink>
      ))}
    </div>
  )

  return (
    <div className={lookClass(look)}>
      <div className="topbar">
        <button className="btn" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
          ☰ Menu
        </button>
        <Link to="/pf/painel" className="brand-link" style={{ marginLeft: 'auto', textDecoration: 'none', color: 'inherit' }}>
          <span style={{ fontFamily: 'Sora, sans-serif', fontSize: 13, fontWeight: 600, letterSpacing: '.3px' }}>
            WT <span style={{ color: 'var(--acc)' }}>finanças</span>
          </span>
        </Link>
      </div>

      {open && (
        <>
          <button className="shade" aria-label="Fechar menu" onClick={close} />
          <nav id="menu" className="side" style={{ display: 'flex' }} aria-label="Menu">
            {section('var(--c1)', <PersonIcon />, 'Pessoa Física', 'pf', ENV_SCREENS)}
            {section('var(--c4)', <BuildingIcon />, 'Pessoa Jurídica (CNPJ)', 'pj', ENV_SCREENS)}
            {section('var(--c5)', <GridIcon />, 'Geral', 'geral', GENERAL_SCREENS)}
            <button className="btn" style={{ marginTop: 6 }} role="switch" aria-checked={look.theme === 'dark'} onClick={() => setLook({ theme: look.theme === 'dark' ? 'light' : 'dark' })}>
              Tema escuro: {look.theme === 'dark' ? 'ligado' : 'desligado'}
            </button>
            <button className="btn" style={{ marginTop: 6 }} onClick={() => void signOut()}>
              Sair
            </button>
          </nav>
        </>
      )}

      <main className="main">
        <Outlet context={{ scope, screen, title: scope && screenTitle(scope, screen) }} />
        <footer className="foot">produzido por WT Souza Tech</footer>
      </main>

      <nav className="bottom" aria-label="Menu inferior">
        <NavLink to={`/${env}/painel`} className={({ isActive }) => `nav ${isActive ? 'sel' : ''}`}>
          Painel
        </NavLink>
        <NavLink to={`/${env}/lancamentos`} className={({ isActive }) => `nav ${isActive ? 'sel' : ''}`}>
          Lançar
        </NavLink>
        <NavLink to={`/${env}/contas`} className={({ isActive }) => `nav ${isActive ? 'sel' : ''}`}>
          Contas
        </NavLink>
      </nav>
    </div>
  )
}

