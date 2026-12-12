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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql', '20261210000001_fase4_proventos.sql', '20261211000001_fase4_evolucao.sql', '20261212000001_fase5_bens.sql', '20261213000001_fase6_metas.sql', '20261214000001_fase7_backup.sql', '20261215000001_fase8_recorrencias.sql']) await db.exec(sql(f))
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
const today = async () => (await one<{ d: string }>(`select to_char((now() at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') as d`)).d
const plus = async (days: number) => (await one<{ d: string }>(`select to_char((now() at time zone 'America/Sao_Paulo')::date + $1::int, 'YYYY-MM-DD') as d`, [days])).d
const acc = async (env: string, name: string) => (await one<{ id: string }>(`select id from public.accounts where environment=$1::public.environment and name=$2`, [env, name])).id
const bal = async (id: string) => Number((await one<{ balance: string }>(`select balance from public.account_balances where account_id=$1`, [id])).balance)
const rec = async (o: { desc?: string; amount?: number; freq?: string; start?: string; end?: string | null; env?: string; account?: string } = {}) =>
  (await one<{ id: string }>(
    `select public.save_recurrence($1::public.environment,'despesa',$2,$3::numeric,$4::uuid,null,$5,$6::date,$7::date) as id`,
    [o.env ?? 'PF', o.desc ?? 'Aluguel', o.amount ?? 1500, o.account ?? (await acc('PF', 'Conta corrente')), o.freq ?? 'mensal', o.start ?? (await today()), o.end ?? null])).id
const made = (desc: string) => all<{ due_on: string; status: string; amount: string }>(
  `select to_char(due_on,'YYYY-MM-DD') as due_on, status, amount from public.transaction_list where description=$1 order by due_on`, [desc])

describe('datas da recorrência', () => {
  it('mensal no dia 31: cai no último dia dos meses curtos sem acumular erro', async () => {
    const d = (n: number) => one<{ d: string }>(`select to_char(public.recurrence_date('2026-01-31'::date,'mensal',$1),'YYYY-MM-DD') as d`, [n]).then((r) => r.d)
    expect([await d(0), await d(1), await d(2), await d(3)]).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
    expect((await one<{ d: string }>(`select to_char(public.recurrence_date('2028-02-29'::date,'anual',1),'YYYY-MM-DD') as d`)).d).toBe('2029-02-28')
    expect((await one<{ d: string }>(`select to_char(public.recurrence_date('2026-12-11'::date,'semanal',2),'YYYY-MM-DD') as d`)).d).toBe('2026-12-25')
  })
})

describe('gerar lançamentos', () => {
  it('mensal a partir de hoje: cria hoje e o do mês seguinte como pendentes, fora do saldo', async () => {
    const cc = await acc('PF', 'Conta corrente'), b0 = await bal(cc)
    await rec({ desc: 'Aluguel A' })
    const rows = await made('Aluguel A')
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.status === 'pendente' && Number(r.amount) === 1500)).toBe(true)
    expect(rows[0].due_on).toBe(await today())
    expect(await bal(cc)).toBe(b0)
  })
  it('rodar de novo não cria nada repetido', async () => {
    await rec({ desc: 'Internet' })
    const n0 = (await made('Internet')).length
    const again = (await one<{ n: number }>(`select public.generate_recurrences() as n`)).n
    expect(again).toBe(0)
    expect((await made('Internet')).length).toBe(n0)
  })
  it('semanal cobre 5 semanas à frente (6 datas); fim da série corta', async () => {
    await rec({ desc: 'Faxina', freq: 'semanal', amount: 100 })
    expect(await made('Faxina')).toHaveLength(6)
    await rec({ desc: 'Curso', end: await today() })
    expect(await made('Curso')).toHaveLength(1)
  })
  it('início no passado não gera atrasados: a série começa na próxima data de hoje em diante', async () => {
    const start = (await one<{ d: string }>(`select to_char(((now() at time zone 'America/Sao_Paulo')::date - interval '3 months')::date,'YYYY-MM-DD') as d`)).d
    await rec({ desc: 'Seguro', start })
    const rows = await made('Seguro')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.due_on >= '2000-01-01')).toBe(true)
    expect(rows[0].due_on >= (await today())).toBe(true)
  })
  it('desativada não gera; mudar o valor vale só para as próximas', async () => {
    const id = await rec({ desc: 'Streaming', amount: 40, start: await plus(40) })
    expect(await made('Streaming')).toHaveLength(0)
    await db.query(`update public.recurrences set active=false where id=$1`, [id])
    await db.query(`select public.generate_recurrences(90)`)
    expect(await made('Streaming')).toHaveLength(0)
    await db.query(`update public.recurrences set active=true, amount=55 where id=$1`, [id])
    await db.query(`select public.generate_recurrences(60)`)
    expect((await made('Streaming')).every((r) => Number(r.amount) === 55)).toBe(true)
    await db.query(`update public.recurrences set amount=70 where id=$1`, [id])
    expect((await made('Streaming')).every((r) => Number(r.amount) === 55)).toBe(true)
  })
  it('marcar como pago: entra no saldo uma vez só e a série continua', async () => {
    const cc = await acc('PF', 'Conta corrente')
    await rec({ desc: 'Condomínio', amount: 300 })
    const tx = (await one<{ id: string }>(`select id from public.transaction_list where description='Condomínio' order by due_on limit 1`)).id
    const b0 = await bal(cc)
    await db.query(`select public.mark_paid($1::uuid)`, [tx])
    expect(await bal(cc)).toBe(b0 - 300)
    await db.query(`select public.generate_recurrences()`)
    expect((await made('Condomínio')).length).toBe(2)
  })
})

describe('validações e isolamento', () => {
  it('recusa valor zero, conta de outro ambiente, frequência inválida, fim antes do início', async () => {
    await fails(() => rec({ amount: 0 }), 'maior que zero')
    const pj = await acc('PJ', 'Conta do negócio'), start = await plus(10), hoje = await today()
    await fails(() => rec({ account: pj }), 'mesmo ambiente')
    await fails(() => rec({ freq: 'diaria' }), 'check')
    await fails(() => rec({ start, end: hoje }), 'check')
  })
  it('B não vê nem gera as recorrências de A; anon não acessa', async () => {
    await rec({ desc: 'Só da A' })
    await as('authenticated', B)
    expect(await all(`select 1 from public.recurrences`)).toHaveLength(0)
    expect((await one<{ n: number }>(`select public.generate_recurrences() as n`)).n).toBe(0)
    await as('anon')
    await fails(() => db.query(`select 1 from public.recurrences`), 'permission denied')
    await fails(() => db.query(`select public.generate_recurrences()`), 'permission denied')
    await as('authenticated', A)
  })
})
