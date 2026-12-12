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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql', '20261210000001_fase4_proventos.sql', '20261211000001_fase4_evolucao.sql', '20261212000001_fase5_bens.sql', '20261213000001_fase6_metas.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})


async function fails(run: () => Promise<unknown>, part: string) {
  let m: string | null = null
  try { await run() } catch (e) { m = (e as Error).message }
  expect(m, 'era esperado um erro').not.toBeNull()
  expect(m!.toLowerCase()).toContain(part.toLowerCase())
}
const acc = async (env: string, name: string) => (await all<{ id: string }>(`select id from public.accounts where environment=$1::public.environment and name=$2`, [env, name]))[0].id
const mk = async (env: string, o: { account?: string | null; target?: number } = {}) =>
  (await all<{ id: string }>(`insert into public.goals (environment, name, target_amount, target_on, account_id) values ($1::public.environment,'Viagem',$2,'2027-06-30',$3) returning id`, [env, o.target ?? 5000, o.account ?? null]))[0].id

describe('metas', () => {
  it('cria meta manual e meta ligada a uma conta de dinheiro', async () => {
    await mk('PF')
    await mk('PF', { account: await acc('PF', 'Conta corrente') })
    expect(await all(`select 1 from public.goals`)).toHaveLength(2)
  })
  it('recusa valor alvo zero, conta de outro ambiente, e conta que não guarda dinheiro', async () => {
    await fails(() => mk('PF', { target: 0 }), 'check')
    const pj = await acc('PJ', 'Conta do negócio')
    await fails(() => mk('PF', { account: pj }), 'foreign key')
    const card = (await all<{ id: string }>(`insert into public.accounts (environment, name, kind) values ('PF','Cartão X','cartao') returning id`))[0].id
    await fails(() => mk('PF', { account: card }), 'precisa ser uma conta')
  })
  it('atualiza o valor guardado e desativa; não deixa trocar o dono nem o ambiente', async () => {
    const id = await mk('PF')
    await db.query(`update public.goals set manual_amount=750, active=false where id=$1`, [id])
    const r = (await all<{ manual_amount: string; active: boolean }>(`select manual_amount, active from public.goals where id=$1`, [id]))[0]
    expect(Number(r.manual_amount)).toBe(750); expect(r.active).toBe(false)
    await fails(() => db.query(`update public.goals set environment='PJ' where id=$1`, [id]), 'permission denied')
    await fails(() => db.query(`update public.goals set owner_id=$2 where id=$1`, [id, B]), 'permission denied')
  })
  it('B não vê as metas de A; anon não acessa', async () => {
    await mk('PF')
    await as('authenticated', B)
    expect(await all(`select 1 from public.goals`)).toHaveLength(0)
    await as('anon')
    await fails(() => db.query(`select 1 from public.goals`), 'permission denied')
    await as('authenticated', A)
  })
})
