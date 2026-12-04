# WT finanças

App de finanças pessoal (PF e CNPJ separados, visão consolidada), em português e R$.
Produzido por WT Souza Tech. Uso individual.

Stack: React, TypeScript, Vite, React Router, TanStack Query, Supabase (Auth + PostgreSQL com RLS).

Comece pelo **GUIA.md**.

- `supabase/migrations/`: SQL do banco (rodar no SQL Editor do Supabase, na ordem dos nomes)
- `src/`: o app
- `tests/db.test.ts`: testa o banco de verdade (PostgreSQL em memória, via PGlite) com as mesmas migrações
- `scripts/check-secrets.mjs`: recusa o build se houver chave secreta no código

Fase atual: **2 (parte 1) · Lançamentos e Painel**, sobre a base da fase 1 (projeto, login, banco, RLS, PF/PJ, layout, temas).

Os testes cobrem o banco (RLS, PF x PJ, soma zero, saldos, transferências e totais), o cálculo de períodos, os relatórios e o formato de valores em R$.
