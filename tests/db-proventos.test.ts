// Fase 4 (parte 2): rendimentos de FIIs lançados manualmente.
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
async function fails(run: () => Promise<unknown>, part: string) {
  let m: string | null = null
  try { await run() } catch (e) { m = (e as Error).message }
  expect(m, 'era esperado um erro, mas a operação passou').not.toBeNull()
  expect(m!.toLowerCase()).toContain(part.toLowerCase())
}
const one = async <T = Record<string, unknown>>(q: string, p: unknown[] = []) => (await db.query<T>(q, p)).rows[0]
const all = async <T = Record<string, unknown>>(q: string, p: unknown[] = []) => (await db.query<T>(q, p)).rows
const acc = async (env: string, name: string) => (await one<{ id: string }>(`select id from public.accounts where environment=$1::public.environment and name=$2`, [env, name])).id
const bal = async (id: string) => Number((await one<{ balance: string }>(`select balance from public.account_balances where account_id=$1`, [id])).balance)
const receitas = async (env: string) =>
  Number((await one<{ t: string | null }>(`select sum(total) as t from public.report_rows($1::public.environment,'2020-01-01'::date,'2035-12-31'::date) where kind='receita'`, [env])).t ?? 0)
let n = 0
async function fii(env = 'PF', qty = 100) {
  n += 1
  const cc = await acc(env, env === 'PF' ? 'Conta corrente' : 'Conta do negócio')
  const br = (await one<{ id: string }>(`insert into public.accounts (environment, name, kind) values ($1::public.environment,$2,'investimento') returning id`, [env, `Corretora ${n}`])).id
  const sec = (await one<{ id: string }>(`insert into public.securities (environment, name, ticker, kind, account_id) values ($1::public.environment,$2,'FII'||$3,'fii',$4) returning id`, [env, `FII ${n}`, String(n), br])).id
  if (qty > 0) await db.query(`select public.save_investment_op($1::uuid,'compra','2026-12-01'::date,$2::numeric,10::numeric,0::numeric,$3::uuid)`, [sec, qty, cc])
  return { cc, br, sec }
}
const dist = (sec: string, cash: string, o: { perShare?: number; qty?: number | null; status?: string; date?: string } = {}) =>
  one<{ id: string }>(
    `select public.save_distribution($1::uuid,$2::date,$3::numeric,$4::numeric,$5::uuid,$6) as id`,
    [sec, o.date ?? '2026-12-15', o.perShare ?? 0.09, o.qty ?? null, cash, o.status ?? 'pago']).then((r) => r.id)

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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql', '20261210000001_fase4_proventos.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})

describe('rendimento recebido', () => {
  it('100 cotas x R$ 0,09 = R$ 9,00 de receita na conta; não mexe no custo do investimento', async () => {
    const { cc, br, sec } = await fii()
    const ccB = await bal(cc), brB = await bal(br), recB = await receitas('PF')
    const tx = await dist(sec, cc)
    expect(await bal(cc)).toBe(ccB + 9)
    expect(await bal(br)).toBe(brB)
    expect(Math.round(((await receitas('PF')) - recB) * 100)).toBe(900)
    const row = await one<{ total: string; per_share: string; quantity: string; status: string }>(`select total, per_share, quantity, status from public.distribution_list where transaction_id=$1`, [tx])
    expect(Number(row.total)).toBe(9)
    expect(Number(row.quantity)).toBe(100)
    expect(row.status).toBe('pago')
    const cat = await one<{ name: string }>(`select category_name as name from public.transaction_list where id=$1`, [tx])
    expect(cat.name).toBe('Rendimentos')
  })
  it('quantidade informada vale mais que a atual (data-base antiga)', async () => {
    const { cc, sec } = await fii()
    const ccB = await bal(cc)
    await dist(sec, cc, { qty: 40, perShare: 0.1 })
    expect(await bal(cc)).toBe(ccB + 4)
  })
})

describe('rendimento anunciado', () => {
  it('fica a receber: não entra no saldo até marcar como recebido', async () => {
    const { cc, sec } = await fii()
    const ccB = await bal(cc)
    const tx = await dist(sec, cc, { status: 'pendente' })
    expect(await bal(cc)).toBe(ccB)
    expect((await one<{ status: string }>(`select status from public.distribution_list where transaction_id=$1`, [tx])).status).toBe('pendente')
    await db.query(`select public.mark_paid($1::uuid)`, [tx])
    expect(await bal(cc)).toBe(ccB + 9)
  })
})

describe('validações', () => {
  it('recusa valor zero, total de menos de 1 centavo, sem cotas e conta de outro ambiente', async () => {
    const { cc, sec } = await fii()
    await fails(() => dist(sec, cc, { perShare: 0 }), 'valor por cota')
    await fails(() => dist(sec, cc, { perShare: 0.00001, qty: 10 }), 'menor que 1 centavo')
    const vazio = await fii('PF', 0)
    await fails(() => dist(vazio.sec, cc), 'não tem este ativo')
    const pj = await acc('PJ', 'Conta do negócio')
    await fails(() => dist(sec, pj), 'mesmo ambiente')
    await fails(() => dist(sec, cc, { status: 'x' }), 'situação')
  })
  it('apagar o lançamento apaga o rendimento', async () => {
    const { cc, sec } = await fii()
    const tx = await dist(sec, cc)
    await db.query(`select public.delete_transactions(array[$1::uuid])`, [tx])
    expect(await all(`select 1 from public.distributions where transaction_id=$1`, [tx])).toHaveLength(0)
  })
})

describe('isolamento', () => {
  it('B não vê nem lança rendimento de A; anon não acessa', async () => {
    const { cc, sec } = await fii()
    await dist(sec, cc)
    await as('authenticated', B)
    expect(await all(`select 1 from public.distribution_list`)).toHaveLength(0)
    const bcc = await acc('PF', 'Conta corrente')
    await fails(() => dist(sec, bcc), 'não encontrado')
    await as('anon')
    await fails(() => db.query(`select 1 from public.distributions`), 'permission denied')
    await as('authenticated', A)
    await fails(() => db.query(`insert into public.distributions (environment, security_id, pay_date, per_share, quantity, transaction_id) values ('PF',$1,'2026-12-01',1,1,gen_random_uuid())`, [sec]), 'foreign key')
  })
})
