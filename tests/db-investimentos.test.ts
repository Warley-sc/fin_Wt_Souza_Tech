// Fase 4 (parte 1): investimentos manuais, preço médio e patrimônio.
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
const sum = async (env: string, kind: string) =>
  Number((await one<{ t: string | null }>(`select sum(total) as t from public.report_rows($1::public.environment,'2020-01-01'::date,'2035-12-31'::date) where kind=$2`, [env, kind])).t ?? 0)
const broker = async (env: string, name: string) =>
  (await one<{ id: string }>(`insert into public.accounts (environment, name, kind) values ($1::public.environment,$2,'investimento') returning id`, [env, name])).id
const security = async (env: string, name: string, account: string, kind = 'acao') =>
  (await one<{ id: string }>(`insert into public.securities (environment, name, ticker, kind, account_id) values ($1::public.environment,$2,'tk',$3,$4) returning id`, [env, name, kind, account])).id
const op = async (o: { sec: string; kind: 'compra' | 'venda'; qty: number; price: number; fees?: number; cash: string; on?: string }) =>
  (await one<{ id: string }>(
    `select public.save_investment_op($1::uuid,$2,$3::date,$4::numeric,$5::numeric,$6::numeric,$7::uuid) as id`,
    [o.sec, o.kind, o.on ?? '2026-12-01', o.qty, o.price, o.fees ?? 0, o.cash])).id
const pos = (id: string) => one<{ quantity: string; avg_price: string; cost: string; market_value: string; has_quote: boolean }>(`select quantity, avg_price, cost, market_value, has_quote from public.security_positions where id=$1`, [id])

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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})

describe('compra e preço médio', () => {
  it('comprar é transferência: não é despesa nem receita, e o custo vai para a instituição', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 1')
    const s = await security('PF', 'Ação 1', br)
    const ccB = await bal(cc), despB = await sum('PF', 'despesa'), recB = await sum('PF', 'receita')
    await op({ sec: s, kind: 'compra', qty: 10, price: 10, fees: 5, cash: cc })
    expect(await bal(cc)).toBe(ccB - 105)
    expect(await bal(br)).toBe(105)
    expect(await sum('PF', 'despesa')).toBe(despB)
    expect(await sum('PF', 'receita')).toBe(recB)
    const p = await pos(s)
    expect(Number(p.quantity)).toBe(10)
    expect(Number(p.avg_price)).toBe(10.5) // 105 / 10, com taxas
    expect(Number(p.cost)).toBe(105)
  })

  it('segunda compra recalcula o preço médio; venda não muda o preço médio', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 2')
    const s = await security('PF', 'Ação 2', br)
    await op({ sec: s, kind: 'compra', qty: 10, price: 10, fees: 5, cash: cc })
    await op({ sec: s, kind: 'compra', qty: 10, price: 12, cash: cc })
    let p = await pos(s)
    expect(Number(p.quantity)).toBe(20)
    expect(Number(p.avg_price)).toBe(11.25) // (105 + 120) / 20
    expect(Number(p.cost)).toBe(225)
    await op({ sec: s, kind: 'venda', qty: 5, price: 15, fees: 1, cash: cc })
    p = await pos(s)
    expect(Number(p.quantity)).toBe(15)
    expect(Number(p.avg_price)).toBe(11.25) // não muda
    expect(Number(p.cost)).toBe(168.75)
  })

  it('quantidade fracionada e preço com casas decimais', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 3')
    const s = await security('PF', 'Cripto 1', br, 'cripto')
    await op({ sec: s, kind: 'compra', qty: 0.5, price: 200000.1234, cash: cc })
    const p = await pos(s)
    expect(Number(p.quantity)).toBe(0.5)
    expect(Number(p.cost)).toBe(100000.06)
  })
})

describe('venda', () => {
  it('com lucro: lucro vira receita, o resto devolve o custo; saldos batem', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 4')
    const s = await security('PF', 'Ação 4', br)
    await op({ sec: s, kind: 'compra', qty: 20, price: 11.25, cash: cc })
    const ccB = await bal(cc), recB = await sum('PF', 'receita'), brB = await bal(br)
    await op({ sec: s, kind: 'venda', qty: 5, price: 15, fees: 1, cash: cc })
    expect(await bal(cc)).toBe(ccB + 74)               // 75 - 1 de taxa
    expect(await bal(br)).toBe(brB - 56.25)            // custo da parte vendida
    expect(Math.round(((await sum('PF', 'receita')) - recB) * 100)).toBe(1775) // 74 - 56,25
  })
  it('com prejuízo: vira despesa', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 5')
    const s = await security('PF', 'Ação 5', br)
    await op({ sec: s, kind: 'compra', qty: 10, price: 10, cash: cc })
    const despB = await sum('PF', 'despesa')
    await op({ sec: s, kind: 'venda', qty: 10, price: 8, cash: cc })
    expect(Math.round(((await sum('PF', 'despesa')) - despB) * 100)).toBe(2000)
    expect(Number((await pos(s)).quantity)).toBe(0)
    expect(Number((await pos(s)).cost)).toBe(0)
  })
  it('sem ganho nem perda é só transferência', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 6')
    const s = await security('PF', 'Ação 6', br)
    await op({ sec: s, kind: 'compra', qty: 10, price: 10, cash: cc })
    const despB = await sum('PF', 'despesa'), recB = await sum('PF', 'receita')
    const tx = await op({ sec: s, kind: 'venda', qty: 10, price: 10, cash: cc })
    expect(await sum('PF', 'despesa')).toBe(despB)
    expect(await sum('PF', 'receita')).toBe(recB)
    expect((await one<{ kind: string }>(`select kind from public.transactions where id=$1`, [tx])).kind).toBe('transferencia')
  })
  it('não vende mais do que tem, nem com taxa maior que a venda', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 7')
    const s = await security('PF', 'Ação 7', br)
    await op({ sec: s, kind: 'compra', qty: 10, price: 10, cash: cc })
    await fails(() => op({ sec: s, kind: 'venda', qty: 11, price: 10, cash: cc }), 'só tem 10')
    await fails(() => op({ sec: s, kind: 'venda', qty: 1, price: 1, fees: 5, cash: cc }), 'taxas')
  })
})

describe('cotação e valor de mercado', () => {
  it('sem cotação vale o custo; com cotação vale quantidade x preço (usa a mais recente)', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 8')
    const s = await security('PF', 'FII 1', br, 'fii')
    await op({ sec: s, kind: 'compra', qty: 100, price: 10, cash: cc })
    expect((await pos(s)).has_quote).toBe(false)
    expect(Number((await pos(s)).market_value)).toBe(1000)
    await db.query(`insert into public.quotes (environment, security_id, quoted_on, price) values ('PF',$1,'2026-12-02',11)`, [s])
    await db.query(`insert into public.quotes (environment, security_id, quoted_on, price) values ('PF',$1,'2026-12-05',9.5)`, [s])
    expect(Number((await pos(s)).market_value)).toBe(950)
    await fails(() => db.query(`insert into public.quotes (environment, security_id, quoted_on, price) values ('PF',$1,'2026-12-05',9)`, [s]), 'unique')
    await fails(() => db.query(`insert into public.quotes (environment, security_id, quoted_on, price) values ('PF',$1,'2026-12-06',0)`, [s]), 'check')
  })
})

describe('proteções', () => {
  it('data anterior à última operação é recusada; operação não se edita; só apaga a mais recente', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 9')
    const s = await security('PF', 'Ação 9', br)
    const t1 = await op({ sec: s, kind: 'compra', qty: 10, price: 10, cash: cc, on: '2026-12-03' })
    const t2 = await op({ sec: s, kind: 'compra', qty: 10, price: 20, cash: cc, on: '2026-12-04' })
    await fails(() => op({ sec: s, kind: 'compra', qty: 1, price: 1, cash: cc, on: '2026-12-01' }), 'última operação')
    await fails(() => db.query(`update public.transactions set description='x' where id=$1`, [t2]), 'não pode ser editada')
    await fails(() => db.query(`select public.delete_transactions(array[$1::uuid])`, [t1]), 'mais recente')
    const ccB = await bal(cc)
    await db.query(`select public.delete_transactions(array[$1::uuid])`, [t2])
    expect(await bal(cc)).toBe(ccB + 200)
    expect(Number((await pos(s)).quantity)).toBe(10)
    expect(Number((await pos(s)).avg_price)).toBe(10)
    await db.query(`select public.delete_transactions(array[$1::uuid])`, [t1])
    expect(Number((await pos(s)).quantity)).toBe(0)
  })
  it('ativo com operações não pode ser apagado', async () => {
    const cc = await acc('PF', 'Conta corrente'), br = await broker('PF', 'Corretora 10')
    const s = await security('PF', 'Ação 10', br)
    await op({ sec: s, kind: 'compra', qty: 1, price: 10, cash: cc })
    await fails(() => db.query(`delete from public.securities where id=$1`, [s]), 'foreign key')
  })
  it('instituição precisa ser conta de investimento; conta de origem do mesmo ambiente', async () => {
    const cc = await acc('PF', 'Conta corrente')
    await fails(() => security('PF', 'Ação X', cc), 'conta de investimento')
    const br = await broker('PF', 'Corretora 11'), s = await security('PF', 'Ação 11', br)
    const pj = await acc('PJ', 'Conta do negócio')
    await fails(() => op({ sec: s, kind: 'compra', qty: 1, price: 10, cash: pj }), 'mesmo ambiente')
    await fails(() => op({ sec: s, kind: 'compra', qty: 1, price: 10, cash: br }), 'mesmo ambiente')
    await fails(() => op({ sec: s, kind: 'compra', qty: 0, price: 10, cash: cc }), 'quantidade')
  })
})

describe('isolamento', () => {
  it('PJ não usa instituição PF; B não vê nada de A; anon não acessa', async () => {
    const br = await broker('PF', 'Corretora 12')
    await fails(() => security('PJ', 'Ação PJ', br), 'foreign key')
    const cc = await acc('PF', 'Conta corrente'), s = await security('PF', 'Ação 12', br)
    await op({ sec: s, kind: 'compra', qty: 1, price: 10, cash: cc })
    await as('authenticated', B)
    expect(await all(`select 1 from public.security_positions`)).toHaveLength(0)
    expect(await all(`select 1 from public.security_ops`)).toHaveLength(0)
    const bcc = await acc('PF', 'Conta corrente')
    await fails(() => db.query(`select public.save_investment_op($1::uuid,'compra','2026-12-01'::date,1::numeric,1::numeric,0::numeric,$2::uuid)`, [s, bcc]), 'não encontrado')
    await as('anon')
    await fails(() => db.query(`select 1 from public.securities`), 'permission denied')
    await fails(() => db.query(`select public.save_investment_op(gen_random_uuid(),'compra','2026-12-01'::date,1::numeric,1::numeric,0::numeric,gen_random_uuid())`), 'permission denied')
    await as('authenticated', A)
    await fails(() => db.query(`insert into public.security_ops (environment, security_id, kind, occurred_on, quantity, unit_price, transaction_id) values ('PF',$1,'compra','2026-12-01',1,1,gen_random_uuid())`, [s]), 'foreign key')
  })
})
