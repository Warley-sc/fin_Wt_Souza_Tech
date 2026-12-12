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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql', '20261210000001_fase4_proventos.sql', '20261211000001_fase4_evolucao.sql', '20261212000001_fase5_bens.sql']) await db.exec(sql(f))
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
const acc = async (env: string, name: string) => (await one<{ id: string }>(`select id from public.accounts where environment=$1::public.environment and name=$2`, [env, name])).id
const bal = async (id: string) => Number((await one<{ balance: string }>(`select balance from public.account_balances where account_id=$1`, [id])).balance)
const mk = (env: string, o: { price?: number; tx?: string | null; pay?: string | null; name?: string } = {}) =>
  one<{ id: string }>(
    `select public.save_asset($1::public.environment,$2,'Eletrônico','SN1','2026-12-01'::date,$3::numeric,'2027-12-01'::date,'novo',null,null,$4::uuid,$5::uuid,null) as id`,
    [env, o.name ?? 'Notebook', o.price ?? 3000, o.tx ?? null, o.pay ?? null]).then((r) => r.id)
const expense = async (env: string, accId: string, amount: number) =>
  (await one<{ id: string }>(`select public.save_transaction(p_environment=>$1::public.environment, p_kind=>'despesa', p_description=>'Loja', p_occurred_on=>'2026-12-01'::date, p_amount=>$2::numeric, p_account_id=>$3::uuid) as id`, [env, amount, accId])).id

describe('compra do bem', () => {
  it('criar a despesa junto: sai da conta uma vez só e o bem fica ligado', async () => {
    const cc = await acc('PF', 'Conta corrente'), b0 = await bal(cc)
    const id = await mk('PF', { pay: cc })
    expect(await bal(cc)).toBe(b0 - 3000)
    const a = await one<{ transaction_id: string }>(`select transaction_id from public.assets where id=$1`, [id])
    expect(a.transaction_id).not.toBeNull()
    const t = await one<{ description: string; kind: string }>(`select description, kind from public.transaction_list where id=$1`, [a.transaction_id])
    expect(t.kind).toBe('despesa'); expect(t.description).toBe('Compra: Notebook')
  })
  it('ligar a despesa existente não cria outra despesa; a mesma despesa não serve a dois bens', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const tx = await expense('PF', cc, 500), b0 = await bal(cc)
    const n0 = Number((await one<{ n: string }>(`select count(*) n from public.transactions`)).n)
    await mk('PF', { tx, price: 500, name: 'Cadeira' })
    expect(await bal(cc)).toBe(b0)
    expect(Number((await one<{ n: string }>(`select count(*) n from public.transactions`)).n)).toBe(n0)
    await fails(() => mk('PF', { tx, name: 'Outra' }), 'já está ligada')
  })
  it('validações: ligar e criar juntos, conta de outro ambiente, despesa de outro ambiente, valor negativo', async () => {
    const cc = await acc('PF', 'Conta corrente'), pj = await acc('PJ', 'Conta do negócio')
    const tx = await expense('PF', cc, 10)
    await fails(() => mk('PF', { tx, pay: cc }), 'uma só')
    await fails(() => mk('PF', { pay: pj }), 'mesmo ambiente')
    await fails(() => mk('PJ', { tx }), 'mesmo ambiente')
    await fails(() => mk('PF', { price: -1 }), 'valor pago')
    await fails(() => mk('PF', { price: 0, pay: cc }), 'maior que zero')
  })
  it('apagar a despesa não apaga o bem: só desliga', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const id = await mk('PF', { pay: cc, name: 'Monitor' })
    const tx = (await one<{ transaction_id: string }>(`select transaction_id from public.assets where id=$1`, [id])).transaction_id
    await db.query(`select public.delete_transactions(array[$1::uuid])`, [tx])
    const a = await one<{ transaction_id: string | null; name: string }>(`select transaction_id, name from public.assets where id=$1`, [id])
    expect(a.name).toBe('Monitor'); expect(a.transaction_id).toBeNull()
  })
})

describe('venda do bem', () => {
  it('vender e lançar receita na conta; não vende duas vezes; data não pode ser antes da compra', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const id = await mk('PF', { name: 'Celular' }), b0 = await bal(cc)
    await fails(() => db.query(`select public.sell_asset($1::uuid,'2026-11-01'::date,100::numeric,null)`, [id]), 'antes da compra')
    await db.query(`select public.sell_asset($1::uuid,'2026-12-10'::date,1200::numeric,$2::uuid)`, [id, cc])
    expect(await bal(cc)).toBe(b0 + 1200)
    const a = await one<{ status: string; sold_price: string; sale_transaction_id: string }>(`select status, sold_price, sale_transaction_id from public.assets where id=$1`, [id])
    expect(a.status).toBe('vendido'); expect(Number(a.sold_price)).toBe(1200); expect(a.sale_transaction_id).not.toBeNull()
    await fails(() => db.query(`select public.sell_asset($1::uuid,'2026-12-11'::date,1::numeric,null)`, [id]), 'já foi vendido')
  })
  it('sem conta, só marca como vendido (sem receita)', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const id = await mk('PF', { name: 'Mesa' }), b0 = await bal(cc)
    await db.query(`select public.sell_asset($1::uuid,'2026-12-10'::date,0::numeric,null)`, [id])
    expect(await bal(cc)).toBe(b0)
  })
})

describe('manutenção e isolamento', () => {
  it('registra manutenção e apaga junto com o bem', async () => {
    const id = await mk('PF', { name: 'Impressora' })
    await db.query(`insert into public.asset_events (environment, asset_id, event_on, kind, description, cost) values ('PF',$1,'2026-12-05','manutencao','Troca de cartucho',89.9)`, [id])
    expect(Number((await one<{ n: string }>(`select count(*) n from public.asset_events where asset_id=$1`, [id])).n)).toBe(1)
    await db.query(`delete from public.assets where id=$1`, [id])
    expect(Number((await one<{ n: string }>(`select count(*) n from public.asset_events where asset_id=$1`, [id])).n)).toBe(0)
  })
  it('evento em bem de outro ambiente é recusado', async () => {
    const id = await mk('PF', { name: 'Fone' })
    await fails(() => db.query(`insert into public.asset_events (environment, asset_id, event_on, kind, description) values ('PJ',$1,'2026-12-05','observacao','x')`, [id]), 'foreign key')
  })
  it('B não vê nem vende o bem de A; anon não acessa', async () => {
    const id = await mk('PF', { name: 'Câmera' })
    await as('authenticated', B)
    expect(await all(`select 1 from public.assets`)).toHaveLength(0)
    await fails(() => db.query(`select public.sell_asset($1::uuid,'2026-12-10'::date,1::numeric,null)`, [id]), 'não encontrado')
    await as('anon')
    await fails(() => db.query(`select 1 from public.assets`), 'permission denied')
    await as('authenticated', A)
  })
})
