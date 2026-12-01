import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { lookClass, readCachedLook } from '../lib/look'

export function Login() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!email.trim() || !password) return setError('Informe o e-mail e a senha.')
    setBusy(true)
    setError('')
    const problem = await signIn(email, password)
    if (problem) {
      setError(problem)
      setBusy(false)
    }
  }

  return (
    <div className={lookClass(readCachedLook())}>
      <div className="center">
        <h1 className="brand">
          WT <span>finanças</span>
        </h1>
        <form className="card" onSubmit={submit} noValidate>
          <h2>Entrar</h2>
          <label>
            E-mail
            <input type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label style={{ marginTop: 16 }}>
            Senha
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <div role="alert" className="err" style={{ minHeight: 24, margin: '12px 0' }}>
            {error}
          </div>
          <button className="btn on primary" type="submit" disabled={busy} style={{ width: '100%' }}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <footer className="foot">produzido por WT Souza Tech</footer>
      </div>
    </div>
  )
}
