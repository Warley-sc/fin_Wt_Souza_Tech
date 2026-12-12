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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql', '20261208000001_fase3_dividas.sql', '20261209000001_fase4_investimentos.sql', '20261210000001_fase4_proventos.sql', '20261211000001_fase4_evolucao.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})

describe('foto do patrimônio', () => {
  it('guarda uma foto por ambiente e não duplica no mesmo dia', async () => {
    await db.exec('select public.take_net_worth_snapshot()')
    await db.exec('select public.take_net_worth_snapshot()')
    const rows = await all<{ environment: string }>(`select environment from public.net_worth_snapshots order by 1`)
    expect(rows.map((r) => r.environment)).toEqual(['PF', 'PJ'])
  })
  it('reflete contas, investimentos e dívidas', async () => {
    const cc = (await all<{ id: string }>(`select id from public.accounts where environment='PF' and name='Conta corrente'`))[0].id
    await db.query(`select public.save_transaction(p_environment=>'PF', p_kind=>'receita', p_description=>'x', p_occurred_on=>current_date, p_amount=>1000, p_account_id=>$1::uuid)`, [cc]).catch(async () => {
      await db.query(`select public.save_transaction('PF','receita','x',current_date,1000,$1::uuid)`, [cc])
    })
    const br = (await all<{ id: string }>(`insert into public.accounts (environment, name, kind) values ('PF','Corretora','investimento') returning id`))[0].id
    const sec = (await all<{ id: string }>(`insert into public.securities (environment, name, kind, account_id) values ('PF','Ativo','acao',$1) returning id`, [br]))[0].id
    await db.query(`select public.save_investment_op($1::uuid,'compra',current_date,10::numeric,20::numeric,0::numeric,$2::uuid)`, [sec, cc])
    await db.exec('select public.take_net_worth_snapshot()')
    const r = (await all<{ cash: string; invested: string; debt: string }>(`select cash, invested, debt from public.net_worth_snapshots where environment='PF'`))[0]
    expect(Number(r.cash)).toBe(800)      // 1000 recebidos − 200 investidos
    expect(Number(r.invested)).toBe(200)  // sem cotação, vale o custo
    expect(Number(r.debt)).toBe(0)
  })
  it('B não vê as fotos de A; anon não acessa', async () => {
    await as('authenticated', B)
    await db.exec('select public.take_net_worth_snapshot()')
    expect(await all(`select 1 from public.net_worth_snapshots where owner_id='${A}'`)).toHaveLength(0)
    await as('anon')
    await expect(db.query(`select 1 from public.net_worth_snapshots`)).rejects.toThrow(/permission denied/i)
    await expect(db.query(`select public.take_net_worth_snapshot()`)).rejects.toThrow(/permission denied/i)
  })
})
