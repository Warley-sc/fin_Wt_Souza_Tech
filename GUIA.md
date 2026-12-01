# WT finanças · Fase 1 · Guia passo a passo

Este guia leva você do zero até o app abrindo no seu computador, ligado ao Supabase.
Os nomes dos menus do Supabase podem mudar um pouco com o tempo; o caminho é o mesmo.

## O que a fase 1 entrega

- Projeto React + TypeScript + Vite, em português, visual preto e rosa do protótipo aprovado.
- Login obrigatório (e-mail e senha). Sem login, nada é lido.
- Banco com RLS ligado em todas as tabelas; PF e CNPJ separados por regra do próprio banco.
- Menu lateral, barra inferior no celular, tema escuro/claro, cores (rosa, roxo, azul, verde), esconder valores.
- Contas e saldos de PF e CNPJ lidos do banco (saldo sempre calculado das partidas).
- Telas das próximas fases aparecem com o aviso de quando chegam.

Fica para depois: segundo fator (2FA) no login, lançamentos, anexos, painel completo, backup.

## Parte 1 · Supabase (no navegador)

### 1. Criar o projeto
1. Entre em supabase.com e crie a conta (pode ser com o GitHub).
2. **New project**. Nome: `wt-financas`. Região: **South America (São Paulo)**. Plano: **Free**.
3. Crie a senha do banco e **guarde num lugar seguro** (gerenciador de senhas). O app não usa essa senha.
4. Espere uns minutos até o projeto ficar pronto.

### 2. Desligar o cadastro público
1. No menu à esquerda: **Authentication**.
2. Abra **Sign In / Providers** (também aparece como "Providers").
3. Na configuração geral, **desligue "Allow new users to sign up"** e salve.
Assim, ninguém consegue criar conta sozinho. Só entra quem você criar.

### 3. Criar o seu usuário
1. **Authentication > Users > Add user > Create new user**.
2. Digite o seu e-mail e uma **senha forte e única**.
3. Marque **Auto Confirm User** (para não depender de e-mail de confirmação).
4. Confirme.

### 4. Criar as tabelas (rodar o SQL)
1. Menu **SQL Editor > New query**.
2. Abra o arquivo `supabase/migrations/20261201000001_fase1_base.sql`, copie **tudo** e cole no editor.
3. Clique em **Run**. O esperado é "Success. No rows returned".
4. Abra uma nova consulta, cole o conteúdo de `supabase/migrations/20261201000002_trava_um_usuario.sql` e rode. Ela impede, dentro do próprio banco, que exista um segundo usuário.

Se aparecer erro, copie a mensagem inteira e me mande.

### 5. Copiar o endereço e a chave pública
1. Clique em **Connect** no topo do projeto, ou abra **Settings > API Keys**.
2. Copie:
   - **Project URL** (algo como `https://abcdefgh.supabase.co`)
   - **Publishable key** (começa com `sb_publishable_`)
3. **Não copie** a chave `secret` (`sb_secret_...`) nem a `service_role`. Elas ignoram o RLS e nunca podem ir para o app. Se o seu projeto só mostrar chaves antigas, a chave pública é a `anon` (longa, começa com `eyJ`), nunca a `service_role`.

## Parte 2 · No seu computador

Precisa do Node.js 20 ou mais novo (`node -v` para conferir).

```bash
cd wt-financas
npm install
cp .env.example .env        # no Windows: copy .env.example .env
```

Abra o arquivo `.env` e preencha as duas linhas com o que você copiou no passo 5.

```bash
npm run dev
```

Abra o endereço que aparecer (normalmente http://localhost:5173), entre com o e-mail e a senha do passo 3.

No primeiro login o app cria, uma única vez, as contas e categorias iniciais:
- PF: Conta corrente, Poupança, Carteira (dinheiro)
- CNPJ: Conta do negócio, Caixa (dinheiro)

## Parte 3 · Conferir a segurança

1. No Supabase, **Table Editor**: cada tabela deve mostrar **RLS enabled**.
2. **Advisors > Security Advisor**: não deve haver alerta de tabela sem RLS.
3. No app, saia e tente abrir `/pf/painel`: deve voltar para o login.
4. Rode `npm run check`: confere se há chave secreta no código, o TypeScript, o lint e os testes (inclusive os do banco, com as mesmas regras de acesso).

O `npm run dev` e o `npm run build` já recusam rodar se encontrarem `service_role` ou `sb_secret_` no código ou no `.env`.

## Comandos

| Comando | Para que serve |
|---|---|
| `npm run dev` | abrir o app para desenvolver |
| `npm run build` | gerar a versão final na pasta `dist` |
| `npm run check` | segurança, tipos, lint e testes |

## Publicar (quando quiser)

Cloudflare Pages (ou similar), site estático: comando de build `npm run build`, pasta de saída `dist`, e as duas variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` nas configurações do projeto de lá. O arquivo `public/_redirects` já cuida das rotas.

## Se esquecer a senha

Não há "esqueci minha senha" no app (é de uso só seu). Para trocar: Supabase > Authentication > Users > os três pontos do seu usuário > enviar link de recuperação ou definir nova senha.
