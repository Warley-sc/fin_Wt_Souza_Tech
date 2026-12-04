// Fase 2 (parte 2): comprovantes, bucket privado e exclusão em lote.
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
  try { await run() } catch (e) { message = (e as Error).message }
  expect(message, 'era esperado um erro, mas a operação passou').not.toBeNull()
  expect(message!.toLowerCase()).toContain(part.toLowerCase())
}
const one = async <T = Record<string, unknown>>(q: string, params: unknown[] = []) => (await db.query<T>(q, params)).rows[0]
const acc = async (env: string, name: string) => (await one<{ id: string }>(`select id from public.accounts where environment=$1::public.environment and name=$2`, [env, name])).id
const newTx = async (env: string, account: string) =>
  (await one<{ id: string }>(
    `select public.save_transaction($1::public.environment,'despesa','Mercado','2026-12-01'::date,50::numeric,$2::uuid) as id`,
    [env, account],
  )).id
const attach = (uid: string, env: string, tx: string, name = 'a.png', mime = 'image/png', size = 1000) =>
  db.query(
    `insert into public.attachments (environment, transaction_id, path, file_name, mime_type, size_bytes)
     values ($1::public.environment,$2::uuid,$3,$4,$5,$6)`,
    [env, tx, `${uid}/${env}/${crypto.randomUUID()}.png`, name, mime, size],
  )

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
    -- versão mínima do schema storage do Supabase
    create table storage.buckets (id text primary key, name text, public boolean default false,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
      name text, owner uuid default auth.uid());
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
  await db.exec(sql('20261202000001_fase2_lancamentos.sql'))
  await db.exec(sql('20261202000002_fase2_comprovantes.sql'))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
})

describe('comprovantes', () => {
  it('bucket é privado, com limite de 2 MB e só PNG/JPEG/PDF', async () => {
    await as('postgres')
    const b = await one<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(`select * from storage.buckets where id='receipts'`)
    expect(b.public).toBe(false)
    expect(Number(b.file_size_limit)).toBe(2097152)
    expect(b.allowed_mime_types.sort()).toEqual(['application/pdf', 'image/jpeg', 'image/png'])
  })

  it('anexo vale só para o dono, e o outro usuário não vê', async () => {
    await as('authenticated', A)
    const tx = await newTx('PF', await acc('PF', 'Conta corrente'))
    await attach(A, 'PF', tx)
    expect((await db.query(`select 1 from public.attachments`)).rows).toHaveLength(1)
    await as('authenticated', B)
    expect((await db.query(`select 1 from public.attachments`)).rows).toHaveLength(0)
  })

  it('não anexa a lançamento de outro dono nem com ambiente trocado', async () => {
    await as('authenticated', A)
    const tx = await newTx('PF', await acc('PF', 'Conta corrente'))
    await as('authenticated', B)
    await fails(() => attach(B, 'PF', tx), 'foreign key')
    await as('authenticated', A)
    await fails(() => attach(A, 'PJ', tx), 'foreign key')
  })

  it('rejeita pasta alheia, tipo errado e arquivo acima de 2 MB', async () => {
    await as('authenticated', A)
    const tx = await newTx('PF', await acc('PF', 'Conta corrente'))
    await fails(() => attach(B, 'PF', tx), 'check')            // caminho na pasta de outra pessoa
    await fails(() => attach(A, 'PF', tx, 'x.exe', 'application/x-msdownload'), 'check')
    await fails(() => attach(A, 'PF', tx, 'x.pdf', 'application/pdf', 2097153), 'check')
  })

  it('anon não toca em anexos', async () => {
    await as('anon')
    await fails(() => db.query(`select 1 from public.attachments`), 'permission denied')
    await fails(() => db.query(`select public.delete_transactions('{}')`), 'permission denied')
  })

  it('arquivos: só na própria pasta do bucket', async () => {
    await as('authenticated', A)
    await db.query(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${A}/PF/x.png`])
    await fails(() => db.query(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${B}/PF/x.png`]), 'row-level security')
    await fails(() => db.query(`insert into storage.objects (bucket_id, name) values ('outro', $1)`, [`${A}/PF/y.png`]), 'violates')
    await as('authenticated', B)
    expect((await db.query(`select 1 from storage.objects where name like '${A}/%'`)).rows).toHaveLength(0)
  })
})

describe('delete_transactions', () => {
  it('apaga em lote e devolve os caminhos dos comprovantes', async () => {
    await as('authenticated', A)
    const a = await acc('PF', 'Conta corrente')
    const t1 = await newTx('PF', a), t2 = await newTx('PF', a)
    await attach(A, 'PF', t1); await attach(A, 'PF', t1); await attach(A, 'PF', t2)
    const r = await one<{ p: string[] }>(`select public.delete_transactions(array[$1::uuid,$2::uuid]) as p`, [t1, t2])
    expect(r.p).toHaveLength(3)
    expect((await db.query(`select 1 from public.transactions where id in ($1,$2)`, [t1, t2])).rows).toHaveLength(0)
    expect((await db.query(`select 1 from public.attachments where transaction_id in ($1,$2)`, [t1, t2])).rows).toHaveLength(0)
  })

  it('transferência: apagar um lado apaga o outro e devolve anexos dos dois', async () => {
    await as('authenticated', A)
    const from = await acc('PF', 'Conta corrente'), to = await acc('PJ', 'Conta do negócio')
    const toId = to
    const g = await one<{ id: string }>(
      `select public.save_transfer($1::uuid,$2::uuid,'Aporte','2026-12-01'::date,10::numeric) as id`, [from, toId])
    const sides = (await db.query<{ id: string; environment: string }>(`select id, environment from public.transactions where transfer_group_id is not null`)).rows
    expect(sides).toHaveLength(2)
    await attach(A, sides[0].environment, sides[0].id)
    await attach(A, sides[1].environment, sides[1].id)
    const r = await one<{ p: string[] }>(`select public.delete_transactions(array[$1::uuid]) as p`, [sides[0].id])
    expect(r.p).toHaveLength(2)
    expect((await db.query(`select 1 from public.transactions where transfer_group_id is not null`)).rows).toHaveLength(0)
    expect(g.id).toBeTruthy()
  })

  it('não apaga lançamento de outro dono', async () => {
    await as('authenticated', A)
    const tx = await newTx('PF', await acc('PF', 'Conta corrente'))
    await as('authenticated', B)
    await db.query(`select public.delete_transactions(array[$1::uuid])`, [tx])
    await as('authenticated', A)
    expect((await db.query(`select 1 from public.transactions where id=$1`, [tx])).rows).toHaveLength(1)
  })
})
