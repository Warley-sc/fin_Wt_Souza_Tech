import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { lookClass, readCachedLook } from '../lib/look'

export function MfaChallenge() {
  const { verifyMfa, signOut } = useAuth()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!/^\d{6}$/.test(code.trim())) return setError('Digite os 6 números do app autenticador.')
    setBusy(true); setError('')
    const problem = await verifyMfa(code)
    if (problem) { setError(problem); setBusy(false); setCode('') }
  }

  return (
    <div className={lookClass(readCachedLook())}>
      <div className="center">
        <h1 className="brand">WT <span>finanças</span></h1>
        <form className="card" onSubmit={submit} noValidate>
          <h2>Código de segurança</h2>
          <div className="mut">Abra o app autenticador no celular e digite o código de 6 números do WT finanças.</div>
          <label style={{ marginTop: 16 }}>
            Código
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="000000" />
          </label>
          <div role="alert" className="err" style={{ minHeight: 24, margin: '12px 0' }}>{error}</div>
          <button className="btn on primary" type="submit" disabled={busy} style={{ width: '100%' }}>{busy ? 'Conferindo…' : 'Entrar'}</button>
          <button className="btn" type="button" style={{ width: '100%', marginTop: 10 }} onClick={() => void signOut()}>Sair</button>
        </form>
        <footer className="foot">produzido por WT Souza Tech</footer>
      </div>
    </div>
  )
}
