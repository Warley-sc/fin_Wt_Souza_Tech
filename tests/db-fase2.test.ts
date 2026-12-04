// Fase 2 (parte 1): gravação de lançamentos, transferências, saldos e totais.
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
  let message: string | null = null
  try {
    await run()
  } catch (e) {
    message = (e as Error).message
  }
  expect(message, 'era esperado um erro, mas a operação passou').not.toBeNull()
  expect(message!.toLowerCase()).toContain(part.toLowerCase())
}

const one = async <T = Record<string, unknown>>(q: string, params: unknown[] = []) => (await db.query<T>(q, params)).rows[0]
const acc = async (env: string, name: string) => (await one<{ id: string }>(`select id from public.accounts where environment=$1::public.environment and name=$2`, [env, name])).id
const cat = async (env: string, name: string, kind: string) =>
  (await one<{ id: string }>(`select id from public.categories where environment=$1::public.environment and name=$2 and kind=$3`, [env, name, kind])).id
const balance = async (env: string, name: string) =>
  Number((await one<{ balance: string }>(`select balance from public.account_balances where environment=$1::public.environment and name=$2`, [env, name])).balance)

async function save(o: {
  env?: string; kind?: string; desc?: string; date?: string; amount?: number | string; account: string
  category?: string | null; status?: string; due?: string | null; id?: string | null
}) {
  const r = await one<{ id: string }>(
    `select public.save_transaction($1::public.environment,$2,$3,$4::date,$5::numeric,$6::uuid,$7::uuid,null,$8,$9::date,null,$10::uuid) as id`,
    [o.env ?? 'PF', o.kind ?? 'despesa', o.desc ?? 'Teste', o.date ?? '2026-12-01', o.amount ?? 100, o.account, o.category ?? null, o.status ?? 'pago', o.due ?? null, o.id ?? null],
  )
  return r.id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated, public;
    insert into auth.users (id, email) values ('${A}', 'a@x.com'), ('${B}', 'b@x.com');
  `)
  await db.exec(sql('20261201000001_fase1_base.sql'))
  // usuário A já existia na fase 1 (antes da conta "Transferências")
  await as('authenticated', A)
  await db.exec('select public.bootstrap_user()')
  await as('postgres')
  await db.exec(sql('20261202000001_fase2_lancamentos.sql'))
  await as('authenticated', A)
  await db.exec('select public.bootstrap_user()')
  await as('authenticated', B)
  await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})

describe('contas internas', () => {
  it('quem já existia ganha "Transferências" e o bootstrap é repetível', async () => {
    await as('authenticated', A)
    await db.exec('select public.bootstrap_user()')
    const r = await db.query(`select environment from public.accounts where kind='interna' and name='Transferências' order by 1`)
    expect(r.rows).toHaveLength(2)
    const n = await one<{ n: number }>(`select count(*)::int n from public.accounts where kind='interna'`)
    expect(n.n).toBe(8)
  })
})

describe('receita e despesa', () => {
  it('despesa paga baixa o saldo; pendente só entra quando for paga', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente')
    const mercado = await cat('PF', 'Mercado', 'despesa')
    await save({ account: cc, amount: 286.4, category: mercado, desc: 'Mercado' })
    expect(await balance('PF', 'Conta corrente')).toBe(-286.4)

    const pend = await save({ account: cc, amount: 1500, desc: 'Aluguel', status: 'pendente', due: '2026-12-05' })
    expect(await balance('PF', 'Conta corrente')).toBe(-286.4)
    await db.query(`select public.mark_paid($1::uuid)`, [pend])
    expect(await balance('PF', 'Conta corrente')).toBe(-1786.4)
    const row = await one<{ status: string; settled_on: string | null }>(`select status, settled_on::text from public.transactions where id=$1`, [pend])
    expect(row.status).toBe('pago')
    expect(row.settled_on).not.toBeNull()
    await db.query(`select public.mark_paid($1::uuid, false)`, [pend])
    expect(await balance('PF', 'Conta corrente')).toBe(-286.4)
  })

  it('receita soma na conta', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente')
    const before = await balance('PF', 'Conta corrente')
    await save({ kind: 'receita', account: cc, amount: 7500, category: await cat('PF', 'Salário', 'receita'), desc: 'Salário' })
    expect(await balance('PF', 'Conta corrente')).toBe(before + 7500)
  })

  it('recusa valor zero, negativo e arredondado para zero', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente')
    for (const amount of [0, -5, 0.004]) await fails(() => save({ account: cc, amount }), 'maior que zero')
  })

  it('recusa conta de outro ambiente, conta interna e categoria incompatível', async () => {
    await as('authenticated', A)
    const pj = await acc('PJ', 'Conta do negócio')
    const cc = await acc('PF', 'Conta corrente')
    const interna = await acc('PF', 'Despesas')
    const catReceita = await cat('PF', 'Salário', 'receita')
    const catPj = await cat('PJ', 'Hospedagem', 'despesa')
    await fails(() => save({ env: 'PF', account: pj }), 'conta deste ambiente')
    await fails(() => save({ env: 'PF', account: interna }), 'conta deste ambiente')
    await fails(() => save({ account: cc, category: catReceita }), 'categoria')
    await fails(() => save({ account: cc, category: catPj }), 'categoria')
    await fails(() => save({ account: cc, kind: 'transferencia' }), 'tipo')
  })

  it('editar troca valor, conta e ambiente sem deixar partidas velhas', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente')
    const pj = await acc('PJ', 'Conta do negócio')
    const id = await save({ account: cc, amount: 50, desc: 'Antes' })
    await save({ id, env: 'PJ', account: pj, amount: 80, desc: 'Depois', category: await cat('PJ', 'Hospedagem', 'despesa') })
    const t = await one<{ environment: string; description: string }>(`select environment::text, description from public.transactions where id=$1`, [id])
    expect(t).toEqual({ environment: 'PJ', description: 'Depois' })
    const e = await one<{ n: number; s: string }>(`select count(*)::int n, sum(amount)::text s from public.entries where transaction_id=$1`, [id])
    expect(e).toEqual({ n: 2, s: '0.00' })
    await fails(() => save({ id: '99999999-9999-9999-9999-999999999999', account: cc }), 'não encontrado')
  })

  it('excluir apaga o lançamento e as partidas', async () => {
    await as('authenticated', A)
    const id = await save({ account: await acc('PF', 'Conta corrente'), amount: 12 })
    await db.query(`select public.delete_transaction($1::uuid)`, [id])
    expect((await one<{ n: number }>(`select count(*)::int n from public.entries where transaction_id=$1`, [id])).n).toBe(0)
    await fails(() => db.query(`select public.delete_transaction($1::uuid)`, [id]), 'não encontrado')
  })
})

describe('transferências', () => {
  it('no mesmo ambiente move o saldo e não é receita nem despesa', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente'), pp = await acc('PF', 'Poupança')
    const c0 = await balance('PF', 'Conta corrente'), p0 = await balance('PF', 'Poupança')
    const before = await one<{ n: number }>(`select count(*)::int n from public.report_rows('PF', null, null) where kind not in ('receita','despesa')`)
    expect(before.n).toBe(0)
    await db.query(`select public.save_transfer($1::uuid,$2::uuid,'Reserva','2026-12-02'::date,300::numeric)`, [cc, pp])
    expect(await balance('PF', 'Conta corrente')).toBe(c0 - 300)
    expect(await balance('PF', 'Poupança')).toBe(p0 + 300)
  })

  it('PF -> PJ cria um lançamento em cada ambiente, ligados, e some no consolidado', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente'), pj = await acc('PJ', 'Conta do negócio')
    const totalBefore = Number((await one<{ s: string }>(`select sum(balance)::text s from public.account_balances where kind <> 'interna'`)).s)
    const pf0 = await balance('PF', 'Conta corrente'), pj0 = await balance('PJ', 'Conta do negócio')
    const g = (await one<{ g: string }>(`select public.save_transfer($1::uuid,$2::uuid,'Aporte','2026-12-03'::date,1000::numeric) as g`, [cc, pj])).g
    expect(await balance('PF', 'Conta corrente')).toBe(pf0 - 1000)
    expect(await balance('PJ', 'Conta do negócio')).toBe(pj0 + 1000)
    const totalAfter = Number((await one<{ s: string }>(`select sum(balance)::text s from public.account_balances where kind <> 'interna'`)).s)
    expect(totalAfter).toBe(totalBefore)
    const envs = await db.query<{ environment: string }>(`select environment::text from public.transactions where transfer_group_id=$1 order by 1`, [g])
    expect(envs.rows.map((r) => r.environment)).toEqual(['PF', 'PJ'])

    // a lista mostra origem e destino dos dois lados
    const list = await db.query<{ from_account_name: string; to_account_name: string; amount: string }>(
      `select from_account_name, to_account_name, amount::text from public.transaction_list where transfer_group_id=$1`, [g])
    expect(list.rows).toHaveLength(2)
    for (const r of list.rows) expect(r).toMatchObject({ from_account_name: 'Conta corrente', to_account_name: 'Conta do negócio', amount: '1000.00' })

    // editar recria os dois lados com o novo valor
    await db.query(`select public.save_transfer($1::uuid,$2::uuid,'Aporte','2026-12-03'::date,400::numeric,null,$3::uuid)`, [cc, pj, g])
    expect(await balance('PF', 'Conta corrente')).toBe(pf0 - 400)
    expect(await balance('PJ', 'Conta do negócio')).toBe(pj0 + 400)
    expect((await one<{ n: number }>(`select count(*)::int n from public.transactions where transfer_group_id=$1`, [g])).n).toBe(2)

    // excluir apaga os dois lados
    await db.query(`select public.delete_transaction((select id from public.transactions where transfer_group_id=$1 limit 1))`, [g])
    expect((await one<{ n: number }>(`select count(*)::int n from public.transactions where transfer_group_id=$1`, [g])).n).toBe(0)
    expect(await balance('PF', 'Conta corrente')).toBe(pf0)
    expect(await balance('PJ', 'Conta do negócio')).toBe(pj0)
  })

  it('recusa mesma conta, conta interna e valor inválido', async () => {
    await as('authenticated', A)
    const cc = await acc('PF', 'Conta corrente'), pp = await acc('PF', 'Poupança')
    const t = (from: string, to: string, v: number) => db.query(`select public.save_transfer($1::uuid,$2::uuid,'x','2026-12-02'::date,$3::numeric)`, [from, to, v])
    await fails(() => t(cc, cc, 10), 'diferente')
    await fails(() => t(cc, pp, 0), 'maior que zero')
    await fails(() => t(cc, '99999999-9999-9999-9999-999999999999', 10), 'contas válidas')
    const interna = await acc('PF', 'Despesas')
    await fails(() => t(cc, interna, 10), 'contas válidas')
  })
})

describe('totais e lista', () => {
  it('report_rows soma por mês, situação e categoria principal, sem transferências', async () => {
    await as('authenticated', B)
    const cc = await acc('PF', 'Conta corrente')
    await save({ account: cc, amount: 40, category: await cat('PF', 'Mercado', 'despesa'), date: '2026-11-10' })
    await save({ account: cc, amount: 60, category: await cat('PF', 'Restaurante', 'despesa'), date: '2026-11-20' })
    await save({ account: cc, amount: 25, category: await cat('PF', 'Transporte', 'despesa'), date: '2026-11-21', status: 'pendente' })
    await save({ account: cc, amount: 7000, kind: 'receita', category: await cat('PF', 'Salário', 'receita'), date: '2026-11-25' })
    await db.query(`select public.save_transfer($1::uuid,$2::uuid,'Reserva','2026-11-26'::date,500::numeric)`, [cc, await acc('PF', 'Poupança')])
    const rows = await db.query<{ kind: string; status: string; category_name: string; total: string; month: string }>(
      `select kind, status, category_name, total::text, month::text from public.report_rows('PF', '2026-11-01', '2026-11-30') order by kind, category_name`)
    expect(rows.rows).toEqual([
      { kind: 'despesa', status: 'pago', category_name: 'Alimentação', total: '100.00', month: '2026-11-01' },
      { kind: 'despesa', status: 'pendente', category_name: 'Transporte', total: '25.00', month: '2026-11-01' },
      { kind: 'receita', status: 'pago', category_name: 'Salário', total: '7000.00', month: '2026-11-01' },
    ])
    const none = await one<{ n: number }>(`select count(*)::int n from public.report_rows('PJ', null, null)`)
    expect(none.n).toBe(0)
  })

  it('transaction_list traz valor, conta, categoria e subcategoria', async () => {
    await as('authenticated', B)
    const r = await one<Record<string, string>>(
      `select amount::text, account_name, category_name, category_parent_name from public.transaction_list where description='Teste' and category_name='Restaurante'`)
    expect(r).toEqual({ amount: '60.00', account_name: 'Conta corrente', category_name: 'Restaurante', category_parent_name: 'Alimentação' })
  })
})

describe('segurança das funções', () => {
  it('anon não executa nada', async () => {
    await as('anon')
    await fails(() => db.query(`select public.report_rows(null, null, null)`), 'permission denied')
    await fails(() => db.query(`select public.delete_transaction(gen_random_uuid())`), 'permission denied')
    await fails(() => db.query(`select * from public.transaction_list`), 'permission denied')
  })

  it('um usuário não enxerga nem apaga lançamentos do outro', async () => {
    await as('authenticated', A)
    const id = await save({ account: await acc('PF', 'Conta corrente'), desc: 'Só do A' })
    await as('authenticated', B)
    expect((await one<{ n: number }>(`select count(*)::int n from public.transaction_list where id=$1`, [id])).n).toBe(0)
    await fails(() => db.query(`select public.delete_transaction($1::uuid)`, [id]), 'não encontrado')
    await fails(() => db.query(`select public.mark_paid($1::uuid)`, [id]), 'não encontrado')
    const totals = await db.query<{ total: string }>(`select total::text from public.report_rows('PF','2026-12-01','2026-12-31') where category_name is null`)
    expect(totals.rows.every((r) => Number(r.total) !== 100)).toBe(true)
  })
})
