import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'

const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'
let db: PGlite
const sql = (f: string) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8')
async function as(role: 'anon' | 'authenticated' | 'postgres', uid: string | null = null) {
  await db.exec('reset role')
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ''])
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}
const all = async <T = Record<string, unknown>>(q: string, p: unknown[] = []) => (await db.query<T>(q, p)).rows

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid default auth.uid());
    alter table storage.objects enable row level security;
    grant usage on schema public, auth, storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated, public;
    insert into auth.users (id, email) values ('${A}', 'a@x.com'), ('${B}', 'b@x.com');
  `)
  await db.exec(sql('20261201000001_fase1_base.sql'))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('postgres')
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261204000001_fase2_orcamentos.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql', '20261210000001_fase4_proventos.sql', '20261211000001_fase4_evolucao.sql', '20261212000001_fase5_bens.sql', '20261213000001_fase6_metas.sql', '20261214000001_fase7_backup.sql', '20261215000001_fase8_recorrencias.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})


const one = async <T = Record<string, unknown>>(q: string, p: unknown[] = []) => (await db.query<T>(q, p)).rows[0]
async function fails(run: () => Promise<unknown>, part: string) {
  let m: string | null = null
  try { await run() } catch (e) { m = (e as Error).message }
  expect(m, 'era esperado um erro').not.toBeNull()
  expect(m!.toLowerCase()).toContain(part.toLowerCase())
}
const TABLES = ['settings', 'payment_methods', 'accounts', 'categories', 'transactions', 'entries', 'attachments', 'budgets', 'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals', 'recurrences']

// Mesmo formato do arquivo que o app baixa.
async function makeBackup(): Promise<Record<string, any>> {
  const tables: Record<string, unknown[]> = {}
  for (const t of TABLES) tables[t] = (await one<{ j: unknown[] }>(`select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) as j from public.${t} x`)).j
  const balances: Record<string, number> = {}
  for (const r of await all<{ account_id: string; balance: string }>(`select account_id, balance from public.account_balances`)) balances[r.account_id] = Number(r.balance)
  return { app: 'wt-financas', format: 1, tables, checks: { balances } }
}
const balanceByName = async () => Object.fromEntries((await all<{ name: string; environment: string; balance: string }>(`select environment||'/'||name as name, balance from public.account_balances order by 1`)).map((r) => [r.name, Number(r.balance)]))
const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, Number((await one<{ n: string }>(`select count(*) n from public.${t}`)).n)])))

// Simula o desastre: apaga tudo da conta (como num banco novo) e refaz o primeiro acesso.
async function wipe() {
  await as('postgres')
  await db.exec('set session_replication_role = replica')
  for (const t of [...TABLES].reverse()) await db.query(`delete from public.${t} where owner_id = $1`, [A])
  await db.exec('set session_replication_role = origin')
  await as('authenticated', A)
  await db.exec('select public.bootstrap_user()')
}

let backup: Record<string, any>
let before: { bal: Record<string, number>; cnt: Record<string, number> }

describe('backup e restauração', () => {
  it('monta uma conta com de tudo um pouco e gera o backup', async () => {
    const cc = (await all<{ id: string }>(`select id from public.accounts where environment='PF' and name='Conta corrente'`))[0].id
    const pj = (await all<{ id: string }>(`select id from public.accounts where environment='PJ' and name='Conta do negócio'`))[0].id
    await db.query(`select public.save_transaction(p_environment=>'PF', p_kind=>'receita', p_description=>'Salário', p_occurred_on=>'2026-12-01'::date, p_amount=>5000::numeric, p_account_id=>$1::uuid)`, [cc])
    await db.query(`select public.save_transaction(p_environment=>'PJ', p_kind=>'receita', p_description=>'Site', p_occurred_on=>'2026-12-02'::date, p_amount=>1500::numeric, p_account_id=>$1::uuid)`, [pj])
    const card = (await all<{ id: string }>(`insert into public.accounts (environment, name, kind, closing_day, due_day) values ('PF','Cartão','cartao',10,20) returning id`))[0].id
    await db.query(`select public.save_card_purchase('PF','Notebook','2026-12-03'::date,600::numeric,3,$1::uuid)`, [card])
    const br = (await all<{ id: string }>(`insert into public.accounts (environment, name, kind) values ('PF','Corretora','investimento') returning id`))[0].id
    const sec = (await all<{ id: string }>(`insert into public.securities (environment, name, ticker, kind, account_id) values ('PF','Fundo','FII1','fii',$1) returning id`, [br]))[0].id
    await db.query(`select public.save_investment_op($1::uuid,'compra','2026-12-04'::date,100::numeric,10::numeric,0::numeric,$2::uuid)`, [sec, cc])
    await db.query(`select public.save_distribution($1::uuid,'2026-12-10'::date,0.09::numeric,null,$2::uuid,'pago')`, [sec, cc])
    await db.query(`select public.save_asset('PF','Monitor',null,null,'2026-12-05'::date,800::numeric,null,'novo',null,null,null,$1::uuid,null)`, [cc])
    await db.query(`insert into public.goals (environment, name, target_amount) values ('PF','Viagem',3000)`)
    await db.query(`select public.save_recurrence('PF','despesa','Aluguel',1500::numeric,$1::uuid,null,'mensal',current_date,null)`, [cc])
    await db.query(`select public.take_net_worth_snapshot()`)
    before = { bal: await balanceByName(), cnt: await counts() }
    backup = await makeBackup()
    expect(before.cnt.transactions).toBeGreaterThan(5)
    expect(before.cnt.installments).toBe(3)
    expect(before.cnt.security_ops).toBe(1)
  })

  it('restaura numa conta vazia e reproduz os mesmos saldos e quantidades', async () => {
    await wipe()
    const r = (await one<{ r: { restored: Record<string, number> } }>(`select public.restore_backup($1::jsonb) as r`, [JSON.stringify(backup)])).r
    expect(r.restored.transactions).toBe(before.cnt.transactions)
    expect(await balanceByName()).toEqual(before.bal)
    expect(await counts()).toEqual(before.cnt)
    // tudo agora pertence ao novo usuário
    for (const t of TABLES) expect(Number((await one<{ n: string }>(`select count(*) n from public.${t} where owner_id <> '${A}'`)).n)).toBe(0)
  })

  it('depois de restaurar, o app continua funcionando: novo lançamento e nova operação de investimento', async () => {
    const cc = (await all<{ id: string }>(`select id from public.accounts where environment='PF' and name='Conta corrente'`))[0].id
    const b0 = (await balanceByName())['PF/Conta corrente']
    await db.query(`select public.save_transaction(p_environment=>'PF', p_kind=>'despesa', p_description=>'Pós-restauração', p_occurred_on=>'2026-12-11'::date, p_amount=>10::numeric, p_account_id=>$1::uuid)`, [cc])
    expect((await balanceByName())['PF/Conta corrente']).toBe(b0 - 10)
    const sec = (await all<{ id: string }>(`select id from public.securities`))[0].id
    await db.query(`select public.save_investment_op($1::uuid,'compra','2026-12-11'::date,5::numeric,10::numeric,0::numeric,$2::uuid)`, [sec, cc])
    expect(Number((await one<{ q: string }>(`select quantity q from public.security_positions where id=$1`, [sec])).q)).toBe(105)
  })

  it('recusa restaurar em conta que já tem dados (inclusive repetir o mesmo backup)', async () => {
    await fails(() => db.query(`select public.restore_backup($1::jsonb)`, [JSON.stringify(backup)]), 'conta vazia')
  })

  it('arquivo alterado: saldo diferente do registrado não é restaurado e nada fica gravado', async () => {
    await wipe()
    const bad = structuredClone(backup)
    const first = Object.keys(bad.checks.balances)[0]
    bad.checks.balances[first] = bad.checks.balances[first] + 1
    await fails(() => db.query(`select public.restore_backup($1::jsonb)`, [JSON.stringify(bad)]), 'saldos não batem')
    expect(Number((await one<{ n: string }>(`select count(*) n from public.transactions`)).n)).toBe(0)
    expect(Number((await one<{ n: string }>(`select count(*) n from public.accounts`)).n)).toBeGreaterThan(0) // contas iniciais continuam
  })

  it('arquivo com lançamento desbalanceado é recusado pelo livro-razão', async () => {
    await wipe()
    const bad = structuredClone(backup)
    bad.tables.entries[0].amount = Number(bad.tables.entries[0].amount) + 5
    const k = bad.tables.entries[0].account_id as string
    bad.checks.balances[k] = Number(bad.checks.balances[k]) + 5 // saldo "combina", mas o lançamento fica desbalanceado
    await fails(() => db.query(`select public.restore_backup($1::jsonb)`, [JSON.stringify(bad)]), 'somem zero')
    expect(Number((await one<{ n: string }>(`select count(*) n from public.transactions`)).n)).toBe(0)
  })

  it('backup antigo, de antes das recorrências, continua restaurando', async () => {
    await wipe()
    const old = structuredClone(backup)
    delete old.tables.recurrences
    // o backup antigo não tem os lançamentos gerados por recorrência, então refaz o arquivo sem eles
    const gen = new Set(old.tables.transactions.filter((t: any) => t.notes === 'Gerado pela recorrência').map((t: any) => t.id))
    old.tables.transactions = old.tables.transactions.filter((t: any) => !gen.has(t.id))
    old.tables.entries = old.tables.entries.filter((e: any) => !gen.has(e.transaction_id))
    await db.query(`select public.restore_backup($1::jsonb)`, [JSON.stringify(old)])
    expect(Number((await one<{ n: string }>(`select count(*) n from public.recurrences`)).n)).toBe(0)
  })

  it('arquivo que não é do app, ou incompleto, é recusado', async () => {
    await wipe()
    await fails(() => db.query(`select public.restore_backup('{"app":"outro"}'::jsonb)`), 'não é um backup')
    const bad = structuredClone(backup); delete bad.tables.goals
    await fails(() => db.query(`select public.restore_backup($1::jsonb)`, [JSON.stringify(bad)]), 'falta a tabela')
  })

  it('anon não restaura; uso do banco lista as tabelas', async () => {
    const u = await all<{ table_name: string; bytes: string }>(`select table_name, bytes from public.db_usage()`)
    expect(u.map((x) => x.table_name)).toContain('transactions')
    expect(u.every((x) => Number(x.bytes) > 0)).toBe(true)
    await as('anon')
    await fails(() => db.query(`select public.restore_backup('{}'::jsonb)`), 'permission denied')
    await as('authenticated', A)
  })
})
