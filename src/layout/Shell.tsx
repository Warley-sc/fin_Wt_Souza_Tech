import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Switch } from '../components/Switch'
import { useApp } from '../data/AppData'
import { lookClass } from '../lib/look'
import { BuildingIcon, GearIcon, MenuIcon, PersonIcon } from './Icons'
import { ENV_SCREENS, GENERAL_SCREENS, SCOPE_LABEL, screenTitle, type Scope } from './nav'

function parse(pathname: string): { scope: Scope | null; screen: string } {
  const [scope, screen] = pathname.split('/').filter(Boolean)
  return { scope: scope === 'pf' || scope === 'pj' || scope === 'geral' ? scope : null, screen: screen ?? '' }
}

export function Shell() {
  const { look, setLook } = useApp()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const { scope, screen } = parse(pathname)
  const env: 'pf' | 'pj' = scope === 'pj' ? 'pj' : 'pf'
  const close = () => setOpen(false)

  const shown = scope ?? 'pf'
  const items = shown === 'geral' ? GENERAL_SCREENS.filter(([id]) => id !== 'config') : ENV_SCREENS
  const goScope = (to: Scope) => {
    const list = to === 'geral' ? GENERAL_SCREENS : ENV_SCREENS
    const keep = list.some(([id]) => id === screen) && screen !== 'config'
    navigate(`/${to}/${keep ? screen : to === 'geral' ? 'consolidado' : 'painel'}`)
    close()
  }

  return (
    <div className={lookClass(look)}>
      <div className="topbar">
        <button type="button" className="circ" aria-label="Menu" title="Menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
          <MenuIcon />
        </button>
        <div className="circs" role="group" aria-label="Escolher visão">
          {(['pf', 'pj'] as const).map((sc) => (
            <button key={sc} type="button" className={`circ ${scope === sc ? 'on' : ''}`} aria-pressed={scope === sc} aria-label={SCOPE_LABEL[sc]} title={SCOPE_LABEL[sc]} onClick={() => goScope(sc)}>
              {sc === 'pf' ? <PersonIcon /> : <BuildingIcon />}
            </button>
          ))}
        </div>
        <Link to="/pf/painel" className="brand-link" style={{ marginLeft: 'auto', textDecoration: 'none', color: 'inherit' }}>
          <span style={{ fontFamily: 'Sora, sans-serif', fontSize: 13, fontWeight: 600, letterSpacing: '.3px' }}>
            WT <span style={{ color: 'var(--acc)' }}>finanças</span>
          </span>
        </Link>
        <Switch on={look.theme === 'dark'} label="Tema escuro" onChange={() => setLook({ theme: look.theme === 'dark' ? 'light' : 'dark' })} />
        <NavLink to="/geral/config" className={({ isActive }) => `gear ${isActive ? 'on' : ''}`} aria-label="Configurações" title="Configurações" onClick={close}>
          <GearIcon />
        </NavLink>
      </div>

      {open && (
        <>
          <button className="shade" aria-label="Fechar menu" onClick={close} />
          <nav id="menu" className="side" style={{ display: 'flex' }} aria-label="Menu">
            {shown !== 'geral' && (
            <NavLink to="/geral/consolidado" className="nav" onClick={close} style={{ fontWeight: 700 }}>
              Geral (PF + CNPJ)
            </NavLink>
            )}
            <div className="group" style={{ borderBottom: 0, marginBottom: 0 }}>{SCOPE_LABEL[shown]}</div>
            {items.map(([id, name]) => (
              <NavLink key={id} to={`/${shown}/${id}`} className={({ isActive }) => `nav ${isActive ? 'sel' : ''}`} onClick={close}>
                {name}
              </NavLink>
            ))}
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

