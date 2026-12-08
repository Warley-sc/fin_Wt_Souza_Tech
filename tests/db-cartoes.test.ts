// Fase 3 (parte 1): cartão de crédito, compra parcelada e pagamento de fatura.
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
const dueOf = async (c: number, d: number, day: string) => (await one<{ d: string }>(`select to_char(public.card_due_date($1,$2,$3::date),'YYYY-MM-DD') as d`, [c, d, day])).d
const newCard = async (env: string, name: string, closing: number | null, due: number | null) =>
  (await one<{ id: string }>(
    `insert into public.accounts (environment, name, kind, closing_day, due_day) values ($1::public.environment,$2,'cartao',$3,$4) returning id`, [env, name, closing, due])).id
const buy = async (o: { env?: string; desc?: string; date?: string; amount: number; n: number; account?: string | null; first?: string | null; cat?: string | null }) =>
  (await one<{ id: string }>(
    `select public.save_card_purchase($1::public.environment,$2,$3::date,$4::numeric,$5,$6::uuid,$7::uuid,null,$8::date) as id`,
    [o.env ?? 'PF', o.desc ?? 'Compra', o.date ?? '2026-12-05', o.amount, o.n, o.account ?? null, o.cat ?? null, o.first ?? null])).id
const despesas = async (env: string, from: string, to: string) =>
  Number((await one<{ t: string | null }>(
    `select sum(total) as t from public.report_rows($1::public.environment,$2::date,$3::date) where kind='despesa'`, [env, from, to])).t ?? 0)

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
  for (const f of ['20261202000001_fase2_lancamentos.sql', '20261202000002_fase2_comprovantes.sql', '20261205000001_fase3_cartoes_parcelas.sql']) await db.exec(sql(f))
  await as('authenticated', A); await db.exec('select public.bootstrap_user()')
  await as('authenticated', B); await db.exec('select public.bootstrap_user()')
  await as('authenticated', A)
})

describe('vencimento da fatura', () => {
  it('fecha dia 10, vence dia 20', async () => {
    expect(await dueOf(10, 20, '2026-12-05')).toBe('2026-12-20')
    expect(await dueOf(10, 20, '2026-12-10')).toBe('2026-12-20') // no dia do fechamento ainda entra
    expect(await dueOf(10, 20, '2026-12-11')).toBe('2027-01-20')
  })
  it('vencimento antes do fechamento cai no mês seguinte', async () => {
    expect(await dueOf(25, 5, '2026-12-10')).toBe('2027-01-05')
    expect(await dueOf(25, 5, '2026-12-26')).toBe('2027-02-05')
  })
  it('dia 31 respeita meses curtos', async () => {
    expect(await dueOf(10, 31, '2027-02-05')).toBe('2027-02-28')
    expect(await dueOf(31, 10, '2027-02-28')).toBe('2027-03-10')
  })
})

describe('compra parcelada', () => {
  it('R$ 100 em 3 vira 33,34 + 33,33 + 33,33 com vencimentos mensais', async () => {
    const card = await newCard('PF', 'Cartão teste 1', 10, 20)
    const tx = await buy({ amount: 100, n: 3, account: card, date: '2026-12-05' })
    const rows = await all<{ number: number; amount: string; due_on: string }>(
      `select number, amount, to_char(due_on,'YYYY-MM-DD') as due_on from public.installment_list where transaction_id=$1 order by number`, [tx])
    expect(rows.map((r) => Number(r.amount))).toEqual([33.34, 33.33, 33.33])
    expect(rows.map((r) => r.due_on)).toEqual(['2026-12-20', '2027-01-20', '2027-02-20'])
    expect(rows.reduce((a, r) => a + Math.round(Number(r.amount) * 100), 0)).toBe(10000)
  })

  it('a compra conta inteira como despesa na data da compra e a dívida fica no cartão', async () => {
    const card = await newCard('PF', 'Cartão teste 2', 10, 20)
    const cc = await acc('PF', 'Conta corrente')
    const before = await despesas('PF', '2026-11-01', '2026-11-30')
    const decBefore = await despesas('PF', '2026-12-01', '2026-12-31')
    const ccBefore = await bal(cc)
    await buy({ amount: 600, n: 3, account: card, date: '2026-11-15' })
    expect((await despesas('PF', '2026-11-01', '2026-11-30')) - before).toBe(600)
    expect(await despesas('PF', '2026-12-01', '2026-12-31')).toBe(decBefore) // as parcelas não viram despesa de novo
    expect(await bal(card)).toBe(-600)
    expect(await bal(cc)).toBe(ccBefore) // conta corrente não mexe
  })

  it('pagar a fatura reduz a dívida e NÃO cria nova despesa', async () => {
    const card = await newCard('PF', 'Cartão teste 3', 10, 20)
    const cc = await acc('PF', 'Conta corrente')
    await buy({ amount: 300, n: 3, account: card, date: '2025-03-05' })
    const spentBefore = await despesas('PF', '2025-01-01', '2027-12-31')
    const ccBefore = await bal(cc)
    const first = await one<{ id: string }>(`select id from public.installment_list where account_id=$1 and number=1`, [card])
    const tx = (await one<{ p: string }>(`select public.pay_installments(array[$1::uuid], $2::uuid, '2025-03-20'::date) as p`, [first.id, cc])).p
    expect(await bal(card)).toBe(-200)
    expect(await bal(cc)).toBe(ccBefore - 100)
    expect(await despesas('PF', '2025-01-01', '2027-12-31')).toBe(spentBefore)
    const row = await one<{ payment_transaction_id: string; paid_on: string }>(`select payment_transaction_id, to_char(paid_on,'YYYY-MM-DD') as paid_on from public.installment_list where id=$1`, [first.id])
    expect(row.payment_transaction_id).toBe(tx)
    expect(row.paid_on).toBe('2025-03-20')
    await fails(() => db.query(`select public.pay_installments(array[$1::uuid], $2::uuid, '2025-03-21'::date)`, [first.id, cc]), 'já foi paga')

    // desfazer: apagar a transferência reabre a parcela e devolve os saldos
    await db.query(`select public.delete_transaction($1)`, [tx])
    expect(await bal(card)).toBe(-300)
    expect(await bal(cc)).toBe(ccBefore)
    expect((await one<{ payment_transaction_id: string | null }>(`select payment_transaction_id from public.installment_list where id=$1`, [first.id])).payment_transaction_id).toBeNull()
  })

  it('compra parcelada não se edita; compra com parcela paga não se apaga; sem pagamento apaga tudo', async () => {
    const card = await newCard('PF', 'Cartão teste 4', 5, 15)
    const cc = await acc('PF', 'Conta corrente')
    const tx = await buy({ amount: 200, n: 2, account: card })
    await fails(() => db.query(`select public.save_transaction('PF','despesa','x','2026-12-05'::date,10::numeric,$1::uuid,null,null,'pago',null,null,$2::uuid)`, [cc, tx]), 'não pode ser editada')
    const i1 = (await one<{ id: string }>(`select id from public.installment_list where transaction_id=$1 and number=1`, [tx])).id
    const pay = (await one<{ p: string }>(`select public.pay_installments(array[$1::uuid], $2::uuid, '2026-12-15'::date) as p`, [i1, cc])).p
    await fails(() => db.query(`select public.delete_transaction($1)`, [tx]), 'parcelas pagas')
    // em lote, compra + pagamento juntos: dá certo
    await db.query(`select public.delete_transactions(array[$1::uuid,$2::uuid])`, [tx, pay])
    expect(await bal(card)).toBe(0)
    expect((await all(`select 1 from public.installments where transaction_id=$1`, [tx]))).toHaveLength(0)
    const tx2 = await buy({ amount: 50, n: 1, account: card })
    await db.query(`select public.delete_transaction($1)`, [tx2])
    expect(await bal(card)).toBe(0)
  })

  it('parcelado sem cartão cria a conta "A pagar" uma vez e exige o 1º vencimento', async () => {
    await fails(() => buy({ amount: 600, n: 3 }), 'vencimento da primeira')
    await buy({ amount: 600, n: 3, first: '2027-01-10', desc: '3 PIX' })
    await buy({ amount: 100, n: 2, first: '2027-01-31', desc: 'Outro' })
    expect((await all(`select 1 from public.accounts where environment='PF' and kind='a_pagar'`))).toHaveLength(1)
    const due = await all<{ d: string }>(`select to_char(due_on,'YYYY-MM-DD') as d from public.installment_list where description='Outro' order by number`)
    expect(due.map((r) => r.d)).toEqual(['2027-01-31', '2027-02-28'])
  })

  it('valida cartão, parcelas, valor e categoria', async () => {
    const semDias = await newCard('PF', 'Cartão sem dias', null, null)
    await fails(() => buy({ amount: 10, n: 1, account: semDias }), 'fechamento')
    const card = await newCard('PF', 'Cartão teste 5', 10, 20)
    await fails(() => buy({ amount: 0, n: 1, account: card }), 'maior que zero')
    await fails(() => buy({ amount: 10, n: 0, account: card }), 'parcelas')
    await fails(() => buy({ amount: 10, n: 121, account: card }), 'parcelas')
    const salario = (await one<{ id: string }>(`select id from public.categories where environment='PF' and name='Salário' and kind='receita'`)).id
    await fails(() => buy({ amount: 10, n: 1, account: card, cat: salario }), 'categoria')
    const cc = await acc('PF', 'Conta corrente')
    await fails(() => buy({ amount: 10, n: 1, account: cc }), 'escolha um cartão')
  })
})

describe('isolamento', () => {
  it('pagamento exige conta do mesmo ambiente e parcelas do mesmo cartão', async () => {
    await as('authenticated', A)
    const cardPF = await newCard('PF', 'Cartão iso 1', 10, 20)
    const cardPF2 = await newCard('PF', 'Cartão iso 2', 10, 20)
    const pjConta = await acc('PJ', 'Conta do negócio')
    const t1 = await buy({ amount: 100, n: 1, account: cardPF }), t2 = await buy({ amount: 100, n: 1, account: cardPF2 })
    const i1 = (await one<{ id: string }>(`select id from public.installment_list where transaction_id=$1`, [t1])).id
    const i2 = (await one<{ id: string }>(`select id from public.installment_list where transaction_id=$1`, [t2])).id
    await fails(() => db.query(`select public.pay_installments(array[$1::uuid], $2::uuid, '2026-12-20'::date)`, [i1, pjConta]), 'mesmo ambiente')
    const cc = await acc('PF', 'Conta corrente')
    await fails(() => db.query(`select public.pay_installments(array[$1::uuid,$2::uuid], $3::uuid, '2026-12-20'::date)`, [i1, i2, cc]), 'mesmo cartão')
    await fails(() => db.query(`select public.pay_installments(array[$1::uuid], $2::uuid, '2026-12-20'::date)`, [i1, cardPF2]), 'conta ou carteira')
  })
  it('B não vê nem paga parcelas de A; cartão de A não serve para B; PJ não usa cartão PF', async () => {
    await as('authenticated', A)
    const card = await newCard('PF', 'Cartão iso 3', 10, 20)
    const tx = await buy({ amount: 80, n: 1, account: card })
    const inst = (await one<{ id: string }>(`select id from public.installment_list where transaction_id=$1`, [tx])).id
    await fails(() => buy({ env: 'PJ', amount: 10, n: 1, account: card }), 'escolha um cartão')
    await as('authenticated', B)
    expect(await all(`select 1 from public.installment_list`)).toHaveLength(0)
    const bcc = await acc('PF', 'Conta corrente')
    await fails(() => db.query(`select public.pay_installments(array[$1::uuid], $2::uuid, '2026-12-20'::date)`, [inst, bcc]), 'não existe')
    await fails(() => buy({ amount: 10, n: 1, account: card }), 'escolha um cartão')
  })
  it('anon não acessa e ninguém apaga parcelas nem muda valor ou vencimento', async () => {
    await as('anon')
    await fails(() => db.query(`select 1 from public.installments`), 'permission denied')
    await fails(() => db.query(`select public.save_card_purchase('PF','x','2026-12-01'::date,10::numeric,1)`), 'permission denied')
    await as('authenticated', A)
    await fails(() => db.query(`delete from public.installments`), 'permission denied')
    await fails(() => db.query(`update public.installments set amount = 1`), 'permission denied')
    await fails(() => db.query(`update public.installments set due_on = '2030-01-01'`), 'permission denied')
  })
})
