import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'

type Enroll = { id: string; qr: string; secret: string }

export function Seguranca() {
  const { refreshAal } = useAuth()
  const qc = useQueryClient()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [enroll, setEnroll] = useState<Enroll | null>(null)
  const [code, setCode] = useState('')
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [wiping, setWiping] = useState(false)

  const load = async () => {
    const f = await supabase.auth.mfa.listFactors()
    setEnabled(Boolean(f.data?.totp.some((x) => x.status === 'verified')))
  }
  if (enabled === null) void load()

  async function start() {
    setBusy(true); setError(''); setOk('')
    try {
      const f = await supabase.auth.mfa.listFactors()
      // sobras de tentativas anteriores que nunca foram confirmadas
      for (const old of (f.data?.all ?? []).filter((x) => x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: old.id })
      const r = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `WT finanças ${new Date().toLocaleDateString('pt-BR')}` })
      if (r.error) throw new Error(r.error.message)
      setEnroll({ id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret })
    } catch {
      setError('Não consegui iniciar o 2FA. No Supabase, confira em Authentication > Sign In / Providers se o MFA (TOTP) está ligado.')
    } finally { setBusy(false) }
  }

  async function confirm() {
    if (!enroll) return
    if (!/^\d{6}$/.test(code.trim())) return setError('Digite os 6 números que o app autenticador mostra.')
    setBusy(true); setError('')
    const ch = await supabase.auth.mfa.challenge({ factorId: enroll.id })
    const v = ch.error ? null : await supabase.auth.mfa.verify({ factorId: enroll.id, challengeId: ch.data.id, code: code.trim() })
    setBusy(false)
    if (!v || v.error) return setError('Código incorreto ou vencido. Digite o código atual e tente de novo.')
    setEnroll(null); setCode(''); setEnabled(true)
    setOk('2FA ativado. Daqui em diante, ao entrar, o app pede o código.')
    await refreshAal()
  }

  async function disable() {
    setBusy(true); setError(''); setOk('')
    const f = await supabase.auth.mfa.listFactors()
    const id = f.data?.totp.find((x) => x.status === 'verified')?.id
    const r = id ? await supabase.auth.mfa.unenroll({ factorId: id }) : null
    setBusy(false)
    if (!r || r.error) return setError('Não consegui desativar. Entre de novo digitando o código e tente outra vez.')
    setEnabled(false); setOk('2FA desativado.')
    await refreshAal()
  }

  async function wipe() {
    setWiping(true); setError(''); setOk('')
    try {
      // 1) apaga os arquivos de comprovantes; 2) apaga os dados; 3) recria contas e categorias iniciais
      const a = await supabase.from('attachments').select('path')
      const paths = (a.data ?? []).map((x) => x.path as string)
      for (let i = 0; i < paths.length; i += 100) await supabase.storage.from('receipts').remove(paths.slice(i, i + 100))
      const w = await supabase.rpc('wipe_my_data', { p_confirm: phrase })
      if (w.error) throw new Error(/relation|function|schema cache/i.test(w.error.message) ? 'Falta rodar o SQL 20261217000001_fase8_2fa_apagar.sql no Supabase (SQL Editor).' : w.error.message)
      const b = await supabase.rpc('bootstrap_user')
      if (b.error) throw new Error(b.error.message)
      await qc.invalidateQueries()
      setPhrase('')
      setOk('Tudo foi apagado. O app voltou às contas e categorias iniciais.')
    } catch (e) { setError((e as Error).message) } finally { setWiping(false) }
  }

  return (
    <>
      <section className="card">
        <h2>Segurança: 2FA</h2>
        <div className="mut">Além da senha, o app pede um código de 6 números gerado por um app autenticador no seu celular (Google Authenticator, Authy, 1Password e outros). Com o 2FA ativado, nem a senha sozinha abre seus dados.</div>
        <div className="row" style={{ borderBottom: 0 }}>
          <span>Situação</span><strong>{enabled === null ? '…' : enabled ? 'Ativado' : 'Desativado'}</strong>
        </div>
        {enabled === false && !enroll && <div className="chips"><button className="btn on primary" disabled={busy} onClick={start}>Ativar 2FA</button></div>}
        {enroll && (
          <div style={{ marginTop: 12 }}>
            <ol style={{ paddingLeft: 18 }}>
              <li>No app autenticador, adicione uma conta e leia este QR code.</li>
              <li>Se não conseguir ler, digite esta chave: <code style={{ wordBreak: 'break-all' }}>{enroll.secret}</code></li>
              <li>Digite aqui o código de 6 números que o app mostrar.</li>
            </ol>
            <img src={enroll.qr} alt="QR code para o app autenticador" width={180} height={180} style={{ background: '#fff', padding: 8, borderRadius: 12 }} />
            <label style={{ marginTop: 12, display: 'block' }}>
              Código
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" />
            </label>
            <div className="chips" style={{ marginTop: 10 }}>
              <button className="btn on primary" disabled={busy} onClick={confirm}>Confirmar</button>
              <button className="btn" onClick={() => { setEnroll(null); setCode('') }}>Cancelar</button>
            </div>
          </div>
        )}
        {enabled && <div className="chips" style={{ marginTop: 10 }}><button className="btn" disabled={busy} onClick={disable}>Desativar 2FA</button></div>}
        <div className="warn" style={{ marginTop: 12 }} role="note">Se perder o celular do autenticador, você não consegue entrar. Para recuperar: Supabase, menu Authentication, aba Users, seu usuário, e remova o fator de autenticação. Guarde a chave do QR code num lugar seguro.</div>
      </section>

      <section className="card">
        <h2>Apagar tudo</h2>
        <div className="mut">Apaga todos os dados do app (PF e CNPJ): lançamentos, contas, cartões, investimentos, bens, metas, contas fixas e comprovantes. Seu login continua e o app volta às contas e categorias iniciais. <strong>Não dá para desfazer.</strong> Baixe um backup em Uso e backup antes.</div>
        <label style={{ marginTop: 12, display: 'block' }}>
          Para confirmar, digite APAGAR TUDO
          <input value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" placeholder="APAGAR TUDO" />
        </label>
        <div className="chips" style={{ marginTop: 10 }}>
          <button className="btn" style={{ color: 'var(--down)' }} disabled={wiping || phrase !== 'APAGAR TUDO'} onClick={wipe}>{wiping ? 'Apagando…' : 'Apagar tudo'}</button>
        </div>
      </section>
      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>
    </>
  )
}
