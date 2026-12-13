import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'

const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'
let db: PGlite
const sql = (f: string) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8')
async function as(role: 'anon' | 'authenticated' | 'postgres', uid: string | null = null, aal = 'aal1') {
  await db.exec('reset role')
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ''])
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, aal })])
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
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant execute on function auth.jwt() to anon, authenticated;
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null);
    insert into auth.users (id, email) values ('${A}', 'a@x.com'), ('${B}', 'b@x.com');
  `)
  await db.exec(sql('20261201000001_fase1_base.sql'))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('postgres')
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261204000001_fase2_orcamentos.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql', '20261210000001_fase4_proventos.sql', '20261211000001_fase4_evolucao.sql', '20261212000001_fase5_bens.sql', '20261213000001_fase6_metas.sql', '20261214000001_fase7_backup.sql', '20261215000001_fase8_recorrencias.sql', '20261216000001_fase8_seguranca.sql', '20261217000001_fase8_2fa_apagar.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})


const rows = async <T,>(q: string) => (await db.query<T>(q)).rows

describe('auditoria de segurança do banco', () => {
  it('toda tabela do app tem RLS ligado e forçado', async () => {
    const t = await rows<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'`)
    expect(t.length).toBeGreaterThan(15)
    expect(t.filter((x) => !x.relrowsecurity || !x.relforcerowsecurity).map((x) => x.relname)).toEqual([])
  })
  it('toda tabela tem política e todas amarram ao dono (auth.uid)', async () => {
    const tables = await rows<{ relname: string }>(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'`)
    const pol = await rows<{ tablename: string; qual: string | null }>(`select tablename, qual from pg_policies where schemaname='public'`)
    for (const { relname } of tables) {
      const mine = pol.filter((p) => p.tablename === relname)
      expect(mine.length, `${relname} sem política`).toBeGreaterThan(0)
      expect(mine.some((p) => (p.qual ?? '').includes('auth.uid')), `${relname}: política não usa auth.uid()`).toBe(true)
    }
  })
  it('anon não tem nenhum privilégio em tabelas, views nem funções do app', async () => {
    const tbl = await rows<{ table_name: string; privilege_type: string }>(`select table_name, privilege_type from information_schema.role_table_grants where grantee='anon' and table_schema='public'`)
    expect(tbl).toEqual([])
    const fn = await rows<{ proname: string }>(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and has_function_privilege('anon', p.oid, 'execute')`)
    expect(fn.map((f) => f.proname)).toEqual([])
  })
  it('views usam o direito de quem consulta (security_invoker)', async () => {
    const v = await rows<{ relname: string; reloptions: string[] | null }>(`select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v'`)
    expect(v.length).toBeGreaterThan(3)
    expect(v.filter((x) => !(x.reloptions ?? []).includes('security_invoker=true')).map((x) => x.relname)).toEqual([])
  })
  it('funções com security definer fixam o search_path', async () => {
    const f = await rows<{ proname: string; proconfig: string[] | null }>(`select p.proname, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef`)
    expect(f.filter((x) => !(x.proconfig ?? []).some((c) => c.startsWith('search_path='))).map((x) => x.proname)).toEqual([])
  })
  it('tabelas sem truncate/references, views só de leitura, e nenhuma linha muda de dono', async () => {
    const g = await rows<{ table_name: string; privilege_type: string }>(`select g.table_name, g.privilege_type from information_schema.role_table_grants g join pg_class c on c.relname=g.table_name join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where g.grantee='authenticated' and g.table_schema='public' and c.relkind='r' and g.privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')`)
    expect(g).toEqual([])
    // views: só leitura
    const w = await rows<{ table_name: string; privilege_type: string }>(`select g.table_name, g.privilege_type from information_schema.role_table_grants g join pg_class c on c.relname=g.table_name join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where g.grantee='authenticated' and g.table_schema='public' and c.relkind='v' and g.privilege_type <> 'SELECT'`)
    expect(w).toEqual([])
    // quem pode alterar linhas não consegue passar a linha para outro dono: toda política tem "with check" amarrado ao dono
    const p = await rows<{ tablename: string; with_check: string | null }>(`select tablename, with_check from pg_policies where schemaname='public' and permissive='PERMISSIVE'`)
    expect(p.filter((x) => !(x.with_check ?? '').includes('auth.uid')).map((x) => x.tablename)).toEqual([])
  })
})

const one = async <T = Record<string, unknown>>(q: string, p: unknown[] = []) => (await db.query<T>(q, p)).rows[0]
const count = async (t: string) => Number((await one<{ n: string }>(`select count(*) n from public.${t}`)).n)
async function fails(run: () => Promise<unknown>, part: string) {
  let m: string | null = null
  try { await run() } catch (e) { m = (e as Error).message }
  expect(m, 'era esperado um erro').not.toBeNull()
  expect(m!.toLowerCase()).toContain(part.toLowerCase())
}

describe('2FA no banco', () => {
  it('toda tabela do app exige a regra do 2FA (para não esquecer tabela nova)', async () => {
    const t = await rows<{ relname: string }>(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'`)
    const p = await rows<{ tablename: string; permissive: string }>(`select tablename, permissive from pg_policies where schemaname='public' and policyname='mfa_required'`)
    expect(p.length).toBe(t.length)
    expect(p.every((x) => x.permissive === 'RESTRICTIVE')).toBe(true)
  })
  it('sem 2FA ativado nada muda', async () => {
    await as('authenticated', A)
    expect(await count('accounts')).toBeGreaterThan(0)
    await db.query(`insert into public.goals (environment, name, target_amount) values ('PF','Meta',100)`)
  })
  it('com 2FA ativado: só com o código (aal2) entra; sem ele não lê nem grava', async () => {
    await as('postgres')
    await db.query(`insert into auth.mfa_factors (user_id, status) values ($1,'verified')`, [A])
    await as('authenticated', A, 'aal1')
    expect(await count('accounts')).toBe(0)
    expect(await count('goals')).toBe(0)
    await fails(() => db.query(`insert into public.goals (environment, name, target_amount) values ('PF','Outra',100)`), 'row-level security')
    await as('authenticated', A, 'aal2')
    expect(await count('accounts')).toBeGreaterThan(0)
    expect(await count('goals')).toBe(1)
    await db.query(`insert into public.goals (environment, name, target_amount) values ('PF','Outra',100)`)
  })
  it('fator ainda não verificado não bloqueia; o outro usuário não é afetado', async () => {
    await as('authenticated', B, 'aal1')
    expect(await count('accounts')).toBeGreaterThan(0)
    await as('postgres')
    await db.query(`insert into auth.mfa_factors (user_id, status) values ($1,'unverified')`, [B])
    await as('authenticated', B, 'aal1')
    expect(await count('accounts')).toBeGreaterThan(0)
  })
})

describe('apagar tudo', () => {
  it('exige o código do 2FA quando ativado e a frase exata', async () => {
    await as('authenticated', A, 'aal1')
    await fails(() => db.query(`select public.wipe_my_data('APAGAR TUDO')`), 'código do autenticador')
    await as('authenticated', A, 'aal2')
    await fails(() => db.query(`select public.wipe_my_data('apagar tudo')`), 'APAGAR TUDO')
    await fails(() => db.query(`select public.wipe_my_data(null)`), 'APAGAR TUDO')
    expect(await count('goals')).toBe(2)
  })
  it('apaga tudo de quem pediu (mesmo com compras, parcelas e investimentos), volta ao inicial e não toca no outro usuário', async () => {
    await as('authenticated', A, 'aal2')
    const cc = (await one<{ id: string }>(`select id from public.accounts where name='Conta corrente' and environment='PF'`)).id
    const card = (await one<{ id: string }>(`insert into public.accounts (environment, name, kind, closing_day, due_day) values ('PF','Cartão','cartao',10,20) returning id`)).id
    await db.query(`select public.save_card_purchase('PF','Notebook','2026-12-03'::date,600::numeric,3,$1::uuid)`, [card])
    const br = (await one<{ id: string }>(`insert into public.accounts (environment, name, kind) values ('PF','Corretora','investimento') returning id`)).id
    const sec = (await one<{ id: string }>(`insert into public.securities (environment, name, kind, account_id) values ('PF','Ação','acao',$1) returning id`, [br])).id
    await db.query(`select public.save_investment_op($1::uuid,'compra','2026-12-04'::date,10::numeric,10::numeric,0::numeric,$2::uuid)`, [sec, cc])
    await db.query(`select public.save_investment_op($1::uuid,'compra','2026-12-05'::date,5::numeric,11::numeric,0::numeric,$2::uuid)`, [sec, cc])
    await db.query(`select public.save_recurrence('PF','despesa','Aluguel',1500::numeric,$1::uuid,null,'mensal',current_date,null)`, [cc])
    await db.query(`select public.take_net_worth_snapshot()`)
    await as('authenticated', B)
    const bTx = await count('transactions'), bAcc = await count('accounts');
    await as('authenticated', A, 'aal2')
    expect(await count('transactions')).toBeGreaterThanOrEqual(5)
    await db.query(`select public.wipe_my_data('APAGAR TUDO')`)
    expect(await count('accounts')).toBe(0)
    await db.query(`select public.bootstrap_user()`)
    for (const t of ['transactions', 'entries', 'installments', 'securities', 'security_ops', 'recurrences', 'goals', 'net_worth_snapshots', 'assets', 'attachments']) expect(await count(t), t).toBe(0)
    expect(await count('accounts')).toBe(bAcc) // as mesmas contas iniciais de quem acabou de entrar
    expect(await count('payment_methods')).toBe(7)
    expect(await count('categories')).toBeGreaterThan(20)
    expect(Number((await one<{ n: string }>(`select count(*) n from public.account_balances where balance <> 0`)).n)).toBe(0)
    await as('authenticated', B)
    expect(await count('transactions')).toBe(bTx); expect(await count('accounts')).toBe(bAcc)
  })
  it('anon não apaga', async () => {
    await as('anon')
    await fails(() => db.query(`select public.wipe_my_data('APAGAR TUDO')`), 'permission denied')
  })
})
