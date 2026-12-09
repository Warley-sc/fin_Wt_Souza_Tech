// Fase 3 (parte 2): dívidas e empréstimos.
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
const receitas = async (env: string) => Number((await one<{ t: string | null }>(`select sum(total) as t from public.report_rows($1::public.environment,'2020-01-01'::date,'2035-12-31'::date) where kind='receita'`, [env])).t ?? 0)
const despesas = async (env: string) => Number((await one<{ t: string | null }>(`select sum(total) as t from public.report_rows($1::public.environment,'2020-01-01'::date,'2035-12-31'::date) where kind='despesa'`, [env])).t ?? 0)
const debt = (o: { env?: string; name: string; principal: number; n: number; each: number; into?: string | null }) =>
  one<{ id: string }>(
    `select public.create_debt($1::public.environment,$2,$3::numeric,$4,$5::numeric,'2027-01-10'::date,'2026-12-05'::date,$6::uuid) as id`,
    [o.env ?? 'PF', o.name, o.principal, o.n, o.each, o.into ?? null]).then((r) => r.id)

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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})

describe('empréstimo recebido na conta', () => {
  it('o dinheiro entra, a dívida nasce, e NÃO é receita', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const ccBefore = await bal(cc), recBefore = await receitas('PF')
    const d = await debt({ name: 'Empréstimo banco', principal: 1000, n: 4, each: 275, into: cc })
    expect(await bal(cc)).toBe(ccBefore + 1000)
    expect(await bal(d)).toBe(-1000)
    expect(await receitas('PF')).toBe(recBefore)
    const rows = await all<{ amount: string; principal: string }>(`select amount, principal from public.installment_list where account_id=$1 order by number`, [d])
    expect(rows).toHaveLength(4)
    expect(rows.every((r) => Number(r.amount) === 275 && Number(r.principal) === 250)).toBe(true)
  })

  it('pagar parcela: principal abate a dívida, só os juros viram despesa', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const d = await debt({ name: 'Empréstimo 2', principal: 1000, n: 4, each: 275, into: cc })
    const ccBefore = await bal(cc), despBefore = await despesas('PF')
    const i1 = (await one<{ id: string }>(`select id from public.installment_list where account_id=$1 and number=1`, [d])).id
    const tx = (await one<{ p: string }>(`select public.pay_installments(array[$1::uuid], $2::uuid, '2027-01-10'::date) as p`, [i1, cc])).p
    expect(await bal(cc)).toBe(ccBefore - 275)
    expect(await bal(d)).toBe(-750)
    expect((await despesas('PF')) - despBefore).toBe(25) // só os juros
    const t = await one<{ amount: string }>(`select amount from public.transaction_list where id=$1`, [tx])
    expect(Number(t.amount)).toBe(275)
    // desfazer
    await db.query(`select public.delete_transaction($1)`, [tx])
    expect(await bal(d)).toBe(-1000)
    expect(await bal(cc)).toBe(ccBefore)
    expect((await despesas('PF')) - despBefore).toBe(0)
  })

  it('quitar todas as parcelas zera a dívida e soma os juros totais', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const d = await debt({ name: 'Empréstimo 3', principal: 100, n: 3, each: 35, into: cc })
    const despBefore = await despesas('PF')
    const ids = (await all<{ id: string }>(`select id from public.installment_list where account_id=$1`, [d])).map((r) => r.id)
    await db.query(`select public.pay_installments($1::uuid[], $2::uuid, '2027-01-10'::date)`, [ids, cc])
    expect(await bal(d)).toBe(0)
    expect(Math.round(((await despesas('PF')) - despBefore) * 100)).toBe(500) // 3 x 35 - 100 = 5,00
  })

  it('principal com centavos é repartido sem perder nada', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const d = await debt({ name: 'Empréstimo 4', principal: 100, n: 3, each: 33.34, into: cc })
    const rows = await all<{ principal: string }>(`select principal from public.installment_list where account_id=$1 order by number`, [d])
    expect(rows.map((r) => Number(r.principal))).toEqual([33.34, 33.33, 33.33])
  })
})

describe('dívida que já existia', () => {
  it('entra como saldo inicial: não mexe em conta nem em receita', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const ccBefore = await bal(cc), recBefore = await receitas('PF'), despBefore = await despesas('PF')
    const d = await debt({ name: 'Financiamento antigo', principal: 5000, n: 10, each: 500 })
    expect(await bal(d)).toBe(-5000)
    expect(await bal(cc)).toBe(ccBefore)
    expect(await receitas('PF')).toBe(recBefore)
    expect(await despesas('PF')).toBe(despBefore)
  })
  it('sem juros (parcela = principal) paga como transferência, sem despesa', async () => {
    const cc = await acc('PF', 'Conta corrente')
    const d = await debt({ name: 'Dívida sem juros', principal: 300, n: 3, each: 100 })
    const despBefore = await despesas('PF')
    const i1 = (await one<{ id: string }>(`select id from public.installment_list where account_id=$1 and number=1`, [d])).id
    const tx = (await one<{ p: string }>(`select public.pay_installments(array[$1::uuid], $2::uuid, '2027-01-10'::date) as p`, [i1, cc])).p
    expect(await despesas('PF')).toBe(despBefore)
    expect((await one<{ kind: string }>(`select kind from public.transactions where id=$1`, [tx])).kind).toBe('transferencia')
    expect(await bal(d)).toBe(-200)
  })
})

describe('validações e isolamento', () => {
  it('rejeita valores inconsistentes e nome repetido', async () => {
    await fails(() => debt({ name: 'X', principal: 0, n: 2, each: 10 }), 'maior que zero')
    await fails(() => debt({ name: 'X', principal: 100, n: 0, each: 60 }), 'parcelas')
    await fails(() => debt({ name: 'X', principal: 100, n: 3, each: 33.33 }), 'somam menos')
    await fails(() => debt({ name: '  ', principal: 100, n: 3, each: 40 }), 'nome')
    await debt({ name: 'Repetida', principal: 100, n: 2, each: 60 })
    await fails(() => debt({ name: 'Repetida', principal: 100, n: 2, each: 60 }), 'já existe')
  })
  it('conta de outro ambiente não recebe o empréstimo; PJ separado do PF', async () => {
    const pj = await acc('PJ', 'Conta do negócio')
    await fails(() => debt({ name: 'Cruzada', principal: 100, n: 2, each: 60, into: pj }), 'mesmo ambiente'.replace('mesmo ambiente', 'deste ambiente'))
    const d = await debt({ env: 'PJ', name: 'Empréstimo PJ', principal: 100, n: 2, each: 60, into: pj })
    const cc = await acc('PF', 'Conta corrente')
    const i = (await one<{ id: string }>(`select id from public.installment_list where account_id=$1 and number=1`, [d])).id
    await fails(() => db.query(`select public.pay_installments(array[$1::uuid], $2::uuid, '2027-01-10'::date)`, [i, cc]), 'mesmo ambiente')
  })
  it('B não vê dívidas de A; anon não cria', async () => {
    await as('authenticated', B)
    expect(await all(`select 1 from public.accounts where kind='emprestimo'`)).toHaveLength(0)
    expect(await all(`select 1 from public.installment_list`)).toHaveLength(0)
    await as('anon')
    await fails(() => db.query(`select public.create_debt('PF','x',10::numeric,1,10::numeric,'2027-01-01'::date,'2026-12-01'::date)`), 'permission denied')
  })
  it('dívida com parcela paga não se apaga antes de desfazer o pagamento', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente')
    const d = await debt({ name: 'Empréstimo 5', principal: 100, n: 2, each: 60, into: cc })
    const origin = (await one<{ transaction_id: string }>(`select transaction_id from public.installment_list where account_id=$1 limit 1`, [d])).transaction_id
    const i1 = (await one<{ id: string }>(`select id from public.installment_list where account_id=$1 and number=1`, [d])).id
    await db.query(`select public.pay_installments(array[$1::uuid], $2::uuid, '2027-01-10'::date)`, [i1, cc])
    await fails(() => db.query(`select public.delete_transactions(array[$1::uuid])`, [origin]), 'parcelas pagas')
  })
})
