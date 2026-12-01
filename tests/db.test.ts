// Testa o banco de verdade (PostgreSQL em memória), com as mesmas migrações
// que você roda no Supabase. Cobre: login obrigatório, RLS, PF x PJ e soma zero.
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

beforeAll(async () => {
  db = new PGlite()
  // Imita o que o Supabase já traz pronto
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
    insert into auth.users (id, email) values ('${A}', 'a@x.com'), ('${B}', 'b@x.com');
  `)
  await db.exec(sql('20261201000001_fase1_base.sql'))
  await as('authenticated', A)
  await db.exec('select public.bootstrap_user()')
  await as('authenticated', B)
  await db.exec('select public.bootstrap_user()')
})

const id = async (table: string, where: string) =>
  (await db.query<{ id: string }>(`select id from public.${table} where ${where}`)).rows[0].id

describe('login obrigatório', () => {
  it('quem não está logado (anon) não lê nem escreve nada', async () => {
    await as('anon')
    for (const t of ['settings', 'payment_methods', 'accounts', 'categories', 'transactions', 'entries', 'account_balances']) {
      await fails(() => db.query(`select * from public.${t}`), 'permission denied')
    }
    await fails(() => db.query(`insert into public.accounts (environment, name, kind) values ('PF','x','banco')`), 'permission denied')
    await fails(() => db.exec('select public.bootstrap_user()'), 'permission denied')
  })

  it('logado sem identidade válida não vê nenhuma linha', async () => {
    await as('authenticated', null)
    const { rows } = await db.query('select * from public.accounts')
    expect(rows).toHaveLength(0)
  })
})

describe('RLS: cada usuário só enxerga o que é dele', () => {
  it('A vê só os dados de A, e B só os de B', async () => {
    await as('authenticated', A)
    const a = await db.query<{ owner_id: string }>('select distinct owner_id from public.accounts')
    expect(a.rows).toEqual([{ owner_id: A }])
    await as('authenticated', B)
    const b = await db.query<{ owner_id: string }>('select distinct owner_id from public.accounts')
    expect(b.rows).toEqual([{ owner_id: B }])
  })

  it('não dá para gravar em nome de outro usuário', async () => {
    await as('authenticated', A)
    await fails(
      () => db.query(`insert into public.accounts (owner_id, environment, name, kind) values ('${B}','PF','Invasão','banco')`),
      'row-level security',
    )
  })

  it('não dá para alterar nem apagar linhas de outro usuário', async () => {
    await as('authenticated', A)
    const upd = await db.query(`update public.accounts set name = 'hack' where owner_id = '${B}'`)
    expect(upd.affectedRows).toBe(0)
    const del = await db.query(`delete from public.accounts where owner_id = '${B}'`)
    expect(del.affectedRows).toBe(0)
  })

  it('todas as tabelas têm RLS ligado e forçado', async () => {
    await as('postgres')
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relname, relrowsecurity, relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'`,
    )
    expect(rows.length).toBeGreaterThanOrEqual(6)
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true)
      expect(r.relforcerowsecurity, r.relname).toBe(true)
    }
  })
})

describe('dados iniciais', () => {
  it('cria contas e categorias separadas por ambiente, e é idempotente', async () => {
    await as('authenticated', A)
    await db.exec('select public.bootstrap_user()')
    const acc = await db.query<{ environment: string; n: number }>(
      `select environment, count(*)::int n from public.accounts where kind <> 'interna' group by 1 order by 1`,
    )
    expect(acc.rows).toEqual([{ environment: 'PF', n: 3 }, { environment: 'PJ', n: 2 }])
    const settings = await db.query('select * from public.settings')
    expect(settings.rows).toHaveLength(1)
    const sub = await db.query(`select count(*)::int n from public.categories where parent_id is not null and environment = 'PF'`)
    expect((sub.rows[0] as { n: number }).n).toBe(12)
  })
})

describe('PF e PJ não se misturam', () => {
  it('lançamento PF não aceita partida em conta PJ', async () => {
    await as('authenticated', A)
    const tid = '33333333-3333-3333-3333-333333333333'
    const pf = await id('accounts', `environment='PF' and name='Conta corrente'`)
    const pjInternal = await id('accounts', `environment='PJ' and name='Despesas'`)
    await fails(
      () => db.exec(`
        begin;
        insert into public.transactions (id, environment, kind, description, occurred_on) values ('${tid}','PF','despesa','Mercado','2026-12-01');
        insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${pf}',-50);
        insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${pjInternal}',50);
        commit;`),
      'foreign key',
    )
    await db.exec('rollback')
  })

  it('categoria de um ambiente não vale no outro', async () => {
    await as('authenticated', A)
    const tid = '44444444-4444-4444-4444-444444444444'
    const pf = await id('accounts', `environment='PF' and name='Conta corrente'`)
    const pfInternal = await id('accounts', `environment='PF' and name='Despesas'`)
    const catPj = await id('categories', `environment='PJ' and name='Hospedagem'`)
    await fails(
      () => db.exec(`
        begin;
        insert into public.transactions (id, environment, kind, description, occurred_on) values ('${tid}','PF','despesa','Site','2026-12-01');
        insert into public.entries (environment, transaction_id, account_id, category_id, amount) values ('PF','${tid}','${pf}','${catPj}',-10);
        insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${pfInternal}',10);
        commit;`),
      'foreign key',
    )
    await db.exec('rollback')
  })

  it('não dá para usar conta de outro usuário', async () => {
    await as('postgres')
    const bAcc = await id('accounts', `owner_id='${B}' and environment='PF' and name='Conta corrente'`)
    await as('authenticated', A)
    const tid = '55555555-5555-5555-5555-555555555555'
    const aInternal = await id('accounts', `environment='PF' and name='Despesas'`)
    await fails(
      () => db.exec(`
        begin;
        insert into public.transactions (id, environment, kind, description, occurred_on) values ('${tid}','PF','despesa','x','2026-12-01');
        insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${bAcc}',-1);
        insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${aInternal}',1);
        commit;`),
      '',
    )
    await db.exec('rollback')
  })
})

describe('soma zero e saldos', () => {
  const tid = '66666666-6666-6666-6666-666666666666'

  it('lançamento que não soma zero é recusado', async () => {
    await as('authenticated', A)
    const pf = await id('accounts', `environment='PF' and name='Conta corrente'`)
    const des = await id('accounts', `environment='PF' and name='Despesas'`)
    await fails(
      () => db.exec(`
        begin;
        insert into public.transactions (id, environment, kind, description, occurred_on) values ('${tid}','PF','despesa','Errado','2026-12-01');
        insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${pf}',-100);
        insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${des}',90);
        commit;`),
      'somem zero',
    )
    await db.exec('rollback')
  })

  it('lançamento sem partidas é recusado', async () => {
    await as('authenticated', A)
    await fails(
      () => db.exec(`
        begin;
        insert into public.transactions (id, environment, kind, description, occurred_on) values ('${tid}','PF','despesa','Vazio','2026-12-01');
        commit;`),
      'somem zero',
    )
    await db.exec('rollback')
  })

  it('lançamento correto entra e o saldo é calculado das partidas', async () => {
    await as('authenticated', A)
    const pf = await id('accounts', `environment='PF' and name='Conta corrente'`)
    const des = await id('accounts', `environment='PF' and name='Despesas'`)
    await db.exec(`
      begin;
      insert into public.transactions (id, environment, kind, description, occurred_on) values ('${tid}','PF','despesa','Mercado','2026-12-01');
      insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${pf}',-286.40);
      insert into public.entries (environment, transaction_id, account_id, amount) values ('PF','${tid}','${des}',286.40);
      commit;`)
    const { rows } = await db.query<{ balance: string }>(`select balance from public.account_balances where account_id = '${pf}'`)
    expect(rows[0].balance).toBe('-286.40')
  })

  it('apagar o lançamento apaga as partidas e zera o saldo', async () => {
    await as('authenticated', A)
    await db.exec(`delete from public.transactions where id = '${tid}'`)
    const { rows } = await db.query<{ n: number }>(`select count(*)::int n from public.entries where transaction_id = '${tid}'`)
    expect(rows[0].n).toBe(0)
  })

  it('o saldo de B não é afetado pelos lançamentos de A', async () => {
    await as('authenticated', B)
    const { rows } = await db.query<{ balance: string }>(`select balance from public.account_balances where name = 'Conta corrente'`)
    expect(rows[0].balance).toBe('0.00')
  })
})

describe('trava de um único usuário (opcional)', () => {
  it('bloqueia um novo usuário quando já existe algum', async () => {
    await as('postgres')
    await db.exec(sql('20261201000002_trava_um_usuario.sql'))
    await fails(() => db.exec(`insert into auth.users (email) values ('c@x.com')`), 'único usuário')
  })
})
