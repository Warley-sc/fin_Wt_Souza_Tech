import { useState } from 'react'
import { makeBackup, saveFile, useRestore, useUsage } from '../data/backup'
import { BACKUP_TABLES, TABLE_LABEL, validateBackup, type Validation } from '../lib/backup'
import { todayBR } from '../lib/period'

const MB = 1024 * 1024
const mb = (n: number) => `${(n / MB).toFixed(n < MB ? 2 : 1).replace('.', ',')} MB`

export function Uso() {
  const usage = useUsage()
  const restore = useRestore()
  const [busy, setBusy] = useState(false)
  const [ok, setOk] = useState('')
  const [error, setError] = useState('')
  const [file, setFile] = useState<{ name: string; data: unknown; result: Validation } | null>(null)
  const [confirm, setConfirm] = useState(false)

  async function download() {
    setBusy(true); setError(''); setOk('')
    try {
      const b = await makeBackup()
      const check = validateBackup(b)
      if (!check.ok) throw new Error(`O backup gerado não passou na conferência: ${check.errors.join(' ')}`)
      saveFile(`wt-financas-backup-${todayBR()}.json`, JSON.stringify(b))
      setOk(`Backup baixado: ${b.tables.transactions.length} lançamentos, ${b.tables.accounts.length} contas. Conferido: lançamentos somam zero e os saldos batem.`)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function pick(f: File | undefined) {
    setFile(null); setConfirm(false); setError(''); setOk('')
    if (!f) return
    try {
      const data = JSON.parse(await f.text()) as unknown
      setFile({ name: f.name, data, result: validateBackup(data) })
    } catch {
      setError('Não consegui ler este arquivo. Escolha um backup .json baixado por este app.')
    }
  }

  async function doRestore() {
    if (!file) return
    setError(''); setOk('')
    try {
      await restore.mutateAsync(file.data)
      setOk('Backup restaurado. Contas, lançamentos e saldos voltaram ao que estava no arquivo.')
      setFile(null); setConfirm(false)
    } catch (e) { setError((e as Error).message); setConfirm(false) }
  }

  const dbBytes = usage.data?.tables.reduce((s, t) => s + t.bytes, 0) ?? 0
  const bar = (used: number, limit: number) => (
    <div className="track" role="img" aria-label={`${((used / limit) * 100).toFixed(1)}% usado`}><div style={{ width: `${Math.min(100, (used / limit) * 100)}%`, height: '100%', background: 'var(--c1)' }} /></div>
  )

  return (
    <>
      <div role="status" style={{ color: 'var(--up)' }}>{ok}</div>
      <div role="alert" className="err">{error}</div>

      <section className="card">
        <h2>Backup</h2>
        <div className="mut">Baixa um arquivo com todos os seus dados (PF e CNPJ): contas, lançamentos, cartões, investimentos, bens e metas. Antes de salvar, o app confere se todos os lançamentos somam zero e se o saldo de cada conta bate.</div>
        <div className="warn" style={{ marginTop: 10 }} role="note">O arquivo não é criptografado e mostra seus dados financeiros. Guarde num lugar seguro e não envie a ninguém. As fotos e PDFs dos comprovantes <strong>não</strong> vão dentro dele.</div>
        <div className="chips" style={{ marginTop: 12 }}>
          <button className="btn on primary" disabled={busy} onClick={download}>{busy ? 'Gerando…' : 'Baixar backup'}</button>
        </div>
      </section>

      <section className="card">
        <h2>Conferir ou restaurar um backup</h2>
        <div className="mut">Escolha um arquivo de backup. Ele é conferido aqui no seu aparelho antes de qualquer coisa.</div>
        <input type="file" accept=".json,application/json" aria-label="Arquivo de backup" style={{ marginTop: 10 }} onChange={(e) => pick(e.target.files?.[0])} />
        {file && (
          <div style={{ marginTop: 12 }} role="status">
            <strong>{file.name}</strong>{file.result.createdAt ? ` · feito em ${new Date(file.result.createdAt).toLocaleString('pt-BR')}` : ''}
            {file.result.ok ? (
              <>
                <div style={{ color: 'var(--up)', margin: '6px 0' }}>Arquivo íntegro: lançamentos somam zero e os saldos conferem.</div>
                <div className="mut" style={{ fontSize: 13 }}>
                  {BACKUP_TABLES.filter((t) => file.result.counts[t] > 0).map((t) => `${TABLE_LABEL[t]}: ${file.result.counts[t]}`).join(' · ')}
                </div>
                <div className="warn" style={{ marginTop: 10 }} role="note">
                  Restaurar só funciona numa conta <strong>vazia</strong>, sem nenhum lançamento ou outros dados (por exemplo, num projeto novo do Supabase). As contas, categorias e meios de pagamento iniciais são trocados pelos do backup. Se algo não bater, nada é gravado.
                </div>
                <div className="chips" style={{ marginTop: 10 }}>
                  <button className="btn" style={confirm ? { color: 'var(--down)' } : undefined} disabled={restore.isPending} onClick={() => (confirm ? doRestore() : setConfirm(true))}>
                    {restore.isPending ? 'Restaurando…' : confirm ? 'Confirmar: restaurar este backup' : 'Restaurar este backup'}
                  </button>
                  {confirm && <button className="btn" onClick={() => setConfirm(false)}>Cancelar</button>}
                </div>
              </>
            ) : (
              <div className="err" style={{ marginTop: 6 }}>
                Este arquivo não passou na conferência e não deve ser restaurado:
                <ul>{file.result.errors.map((e) => <li key={e}>{e}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="card">
        <h2>Uso do plano gratuito</h2>
        {usage.isPending && <div className="mut" role="status">Carregando…</div>}
        {usage.error && <div className="err" role="alert">{(usage.error as Error).message}</div>}
        {usage.data && (
          <>
            <div className="row" style={{ borderBottom: 0 }}><span>Banco de dados</span><strong>{mb(dbBytes)} de 500 MB</strong></div>
            {bar(dbBytes, 500 * MB)}
            <div className="row" style={{ borderBottom: 0, marginTop: 8 }}><span>Comprovantes</span><strong>{mb(usage.data.receiptBytes)} de 1 GB</strong></div>
            {bar(usage.data.receiptBytes, 1024 * MB)}
            <div className="mut" style={{ fontSize: 12, marginTop: 10 }}>Tamanho do banco medido nas suas tabelas; o painel do Supabase mostra o número oficial (inclui o sistema). Para uso pessoal, a estimativa é de poucos MB por ano.</div>
            <details style={{ marginTop: 8 }}>
              <summary>Detalhe por tabela</summary>
              {usage.data.tables.filter((t) => t.row_count > 0).map((t) => (
                <div className="row" key={t.table_name} style={{ fontSize: 13 }}>
                  <span>{TABLE_LABEL[t.table_name as keyof typeof TABLE_LABEL] ?? t.table_name}</span><span>{t.row_count} linhas · {mb(t.bytes)}</span>
                </div>
              ))}
            </details>
          </>
        )}
        <div className="warn" style={{ marginTop: 12 }} role="note">
          O Supabase gratuito pausa o projeto depois de cerca de uma semana sem uso. Se isso acontecer, abra o painel do Supabase e clique em Restore project. Fazer backup de vez em quando evita surpresas.
        </div>
      </section>
    </>
  )
}
