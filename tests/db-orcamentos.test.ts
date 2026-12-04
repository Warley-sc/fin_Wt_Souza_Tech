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
  expect(m, 'era esperado um erro').not.toBeNull()
  expect(m!.toLowerCase()).toContain(part.toLowerCase())
}
const one = async <T = Record<string, unknown>>(q: string, p: unknown[] = []) => (await db.query<T>(q, p)).rows[0]
const cat = async (env: string, name: string, kind: string) =>
  (await one<{ id: string }>(`select id from public.categories where environment=$1::public.environment and name=$2 and kind=$3 and parent_id is null`, [env, name, kind])).id
const budget = (env: string, c: string, amount: number) =>
  db.query(`insert into public.budgets (environment, category_id, amount) values ($1::public.environment,$2::uuid,$3)`, [env, c, amount])

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated, public;
    insert into auth.users (id, email) values ('${A}', 'a@x.com'), ('${B}', 'b@x.com');
  `)
  await db.exec(sql('20261201000001_fase1_base.sql'))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('postgres')
  await db.exec(sql('20261204000001_fase2_orcamentos.sql'))
  await as('authenticated', A)
})

describe('orçamentos', () => {
  it('cria, atualiza e não duplica por categoria', async () => {
    await as('authenticated', A)
    const c = await cat('PF', 'Alimentação', 'despesa')
    await budget('PF', c, 800)
    await fails(() => budget('PF', c, 900), 'unique')
    await db.query(`update public.budgets set amount=950 where category_id=$1`, [c])
    expect(Number((await one<{ amount: string }>(`select amount from public.budgets`)).amount)).toBe(950)
  })
  it('rejeita valor zero, categoria de receita, subcategoria e ambiente trocado', async () => {
    await as('authenticated', A)
    const alim = await cat('PF', 'Moradia', 'despesa')
    await fails(() => budget('PF', alim, 0), 'check')
    const sal = await cat('PF', 'Salário', 'receita')
    await fails(() => budget('PF', sal, 100), 'principal de despesa')
    const sub = (await one<{ id: string }>(`select id from public.categories where parent_id is not null and environment='PF' limit 1`)).id
    await fails(() => budget('PF', sub, 100), 'principal de despesa')
    await fails(() => budget('PJ', alim, 100), 'foreign key')
  })
  it('B não vê nem usa categoria de A', async () => {
    await as('authenticated', B)
    expect((await db.query(`select 1 from public.budgets`)).rows).toHaveLength(0)
    await as('authenticated', A)
    const c = await cat('PF', 'Transporte', 'despesa')
    await as('authenticated', B)
    await fails(() => budget('PF', c, 50), 'orçamento só vale')
  })
  it('anon não acessa', async () => {
    await as('anon')
    await fails(() => db.query(`select 1 from public.budgets`), 'permission denied')
  })
  it('apagar a categoria apaga o orçamento', async () => {
    await as('authenticated', A)
    await db.query(`insert into public.categories (environment, name, kind) values ('PF','Lazer extra','despesa')`)
    const c = await cat('PF', 'Lazer extra', 'despesa')
    await budget('PF', c, 10)
    await db.query(`delete from public.categories where id=$1`, [c])
    expect((await db.query(`select 1 from public.budgets where category_id=$1`, [c])).rows).toHaveLength(0)
  })
})

describe('categorias em 2 níveis', () => {
  it('não permite sub da sub, tipo diferente do pai, nem virar sub tendo filhas', async () => {
    await as('authenticated', A)
    const alim = await cat('PF', 'Alimentação', 'despesa')
    await db.query(`insert into public.categories (environment, name, kind, parent_id) values ('PF','Feira','despesa',$1)`, [alim])
    const feira = (await one<{ id: string }>(`select id from public.categories where name='Feira'`)).id
    await fails(() => db.query(`insert into public.categories (environment, name, kind, parent_id) values ('PF','Orgânicos','despesa',$1)`, [feira]), 'não pode ter subcategoria')
    await fails(() => db.query(`insert into public.categories (environment, name, kind, parent_id) values ('PF','X','receita',$1)`, [alim]), 'mesmo tipo')
    const moradia = await cat('PF', 'Moradia', 'despesa')
    await fails(() => db.query(`update public.categories set parent_id=$1 where id=$2`, [moradia, alim]), 'já tem subcategorias')
  })
})
