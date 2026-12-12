# WT finanças · Guia passo a passo (fases 1 e 2)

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


---

# Fase 2 (parte 1): Lançamentos e Painel

## O que chegou

- **Lançamentos** (PF e CNPJ): novo, editar, duplicar, excluir (com confirmação), marcar como pago/recebido, busca, filtro e período.
- **Receita, despesa e transferência.** Transferência entre PF e CNPJ cria um lançamento em cada lado, ligados; não é receita nem despesa.
- **Painel** com receitas, despesas, quanto sobrou, saldo em contas, gráfico dos últimos 6 meses, gráfico por categoria e próximos vencimentos.
- **Visão consolidada** (PF + CNPJ) com o mesmo painel.
- Totais e saldos são calculados **no banco**. O saldo conta só o que já foi pago ou recebido; o pendente aparece nos totais do período e em "Próximos vencimentos".

Ainda não existem (próximas entregas): orçamentos e categorias editáveis. Parcelas e cartão de crédito chegam na fase 3.

## Como atualizar (passo a passo)

### 1. Rodar o SQL novo no Supabase
1. **SQL Editor > New query** (uma aba vazia).
2. Abra `supabase/migrations/20261202000001_fase2_lancamentos.sql`, copie tudo, cole e clique em **Run**.
3. O esperado é "Success. No rows returned". Rode **uma vez só**: se rodar de novo, aparece "already exists" e nada é estragado.

### 2. Atualizar os arquivos do app
1. Extraia o novo `wt-financas.zip` numa pasta qualquer.
2. Copie o **conteúdo** da pasta `wt-financas` e cole por cima da pasta do seu projeto, aceitando substituir os arquivos. O seu `.env` e a pasta `node_modules` não vêm no zip, então continuam como estão.
3. No terminal, na pasta do projeto: `npm install` (rápido; só confirma que está tudo instalado) e depois `npm run dev`.

### 3. Testar
1. Entre no app. Em **Pessoa Física > Lançamentos**, clique em **+ Novo lançamento**.
2. Crie uma despesa (ex.: Mercado, R$ 50,00) e uma receita. O **Painel** muda e o **saldo da conta** acompanha.
3. Crie uma despesa como **Pendente** (em "Mais opções"). Ela entra em "Próximos vencimentos" e **não mexe no saldo** até você clicar em **Marcar pago**.
4. Crie uma **Transferência** da Conta corrente (PF) para a Conta do negócio (PJ). O saldo cai na PF e sobe na PJ; o total consolidado não muda.
5. Confira a Visão consolidada (Menu > Geral).

Se aparecer "Falta rodar o SQL da fase 2", o passo 1 não foi feito.


# Fase 2 (parte 2): Histórico, Comprovantes e exportação CSV

## O que chegou

- **Histórico** (PF, PJ e Geral): ver por **Semana, Mês, Ano ou Calendário**, com receitas, despesas e resultado do período. Cada lançamento abre com detalhes, comprovantes e as mesmas ações dos Lançamentos.
- **Apagar todos do período**: pede para digitar APAGAR. Apaga também os comprovantes.
- **Exportar CSV**: abre direto no Excel ou Google Planilhas (acentos, vírgula decimal, datas DD/MM/AAAA).
- **Comprovantes**: no formulário do lançamento, escolha foto (PNG/JPEG) ou PDF até 2 MB. Fotos são reduzidas antes de enviar. Ficam num espaço **privado**, só seu. A tela **Comprovantes** mostra a galeria.

## Como atualizar (2 passos)

### 1. Rodar o SQL novo, uma vez
1. No Supabase: **SQL Editor > New query** (aba vazia).
2. Abra `supabase/migrations/20261202000002_fase2_comprovantes.sql`, copie tudo, cole e clique em **Run**. Esperado: "Success. No rows returned".

### 2. Copiar os arquivos
Extraia o zip e copie o **conteúdo** da pasta `wt-financas` por cima do projeto, aceitando substituir. Não precisa `npm install` (nada novo foi instalado). Depois: `npm run dev`.

### Testar
1. **Lançamentos > Novo lançamento**, escolha um arquivo em "Comprovante" e salve. Abra o lançamento (⋯): a miniatura aparece.
2. **Comprovantes** mostra a galeria. **Histórico > Exportar CSV** baixa a planilha.

Se aparecer "Falta rodar um SQL da fase 2", o passo 1 não foi feito.

# Fase 2 (parte 3): Orçamentos e Categorias

## O que chegou

- **Orçamentos** (PF e CNPJ): defina um limite mensal por categoria. A barra mostra quanto já foi gasto no mês (inclui pendentes; subcategorias somam na principal): verde até 80%, rosa de 80% a 100%, vermelho se estourar. O limite vale para todos os meses.
- **Categorias**: criar, renomear, desativar/reativar e apagar. Categoria com lançamentos ou subcategorias não pode ser apagada, só desativada (o histórico continua intacto). Um nível de subcategoria.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole o conteúdo de `supabase/migrations/20261204000001_fase2_orcamentos.sql` e clique em **Run** ("Success. No rows returned"). Se aparecer "already exists", ele já rodou: não rode de novo.
2. **Arquivos:** extraia o zip e copie o conteúdo da pasta `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Menu > Orçamentos > "Definir limite" em uma categoria. Menu > Categorias > crie uma nova.

# Fase 3 (parte 1): Cartão de crédito e compras parceladas

## O que chegou

- **Cartões e parcelas** (PF e CNPJ, no Menu): cadastre o cartão só com **nome, dia de fechamento e dia de vencimento**. Nunca digite número, validade nem CVV.
- **Compra no cartão ou parcelada**: Lançamentos > Novo lançamento > Despesa > **Como foi pago**:
  - *Cartão de crédito*: escolha o cartão e as parcelas. O app calcula a fatura em que cai cada parcela (compra até o dia do fechamento entra na fatura do mês).
  - *Parcelado sem cartão*: PIX, boleto ou dinheiro em várias vezes. Você informa o vencimento da 1ª parcela.
- **A compra conta inteira como despesa na data da compra.** As parcelas são valores a pagar. R$ 100 em 3x vira 33,34 + 33,33 + 33,33.
- **Pagar a fatura** (ou as parcelas a pagar): em Cartões e parcelas, abra a fatura (⋯), clique em Pagar, escolha a conta e a data. Reduz a dívida e tira da conta. **Não é nova despesa.** Para desfazer: "Mostrar faturas pagas" > Desfazer pagamento.
- O **Painel** mostra "Falta pagar em cartões e parcelas". O "Saldo nas contas" não inclui cartões.
- Compra parcelada **não se edita**: se errar, apague (a compra e suas parcelas) e lance de novo. Compra com parcela paga só pode ser apagada depois de desfazer o pagamento.

Ainda não existe: pagamento parcial de fatura.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261205000001_fase3_cartoes_parcelas.sql` e clique em **Run** ("Success. No rows returned"). Se aparecer "already exists", já rodou: não repita. (A mensagem de "texto não existe mais" ao salvar a consulta pode ser ignorada.)
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Cartões e parcelas > cadastre um cartão. Lance uma compra de R$ 100 em 3x no cartão. Veja as 3 parcelas na fatura e pague a primeira.

# Fase 3 (parte 2): Dívidas e empréstimos

## O que chegou

- **Dívidas** (PF e CNPJ, no Menu): cadastre nome, valor da dívida, número de parcelas, valor de cada parcela (com juros) e o vencimento da 1ª.
- **Empréstimo recebido na conta**: escolha em "Dinheiro entrou em". O dinheiro entra na conta e a dívida aparece como "Falta pagar". **Não conta como receita.**
- **Dívida que já existia antes do app**: deixe "sem entrada" e informe quanto falta pagar hoje. Não mexe em nenhuma conta.
- **Pagar parcela**: abra a parcela (⋯) > Pagar. A parte de principal abate a dívida e só a parte de **juros** vira despesa. O app mostra a divisão antes de confirmar. O principal é repartido igual entre as parcelas e o resto de cada parcela é juros. Para desfazer: "Mostrar parcelas pagas" > Desfazer pagamento.
- O **Painel** soma dívidas e cartões em "Falta pagar em cartões e parcelas".

## Como atualizar (2 passos)

1. **SQL, uma vez** (precisa do SQL de cartões já rodado): Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261208000001_fase3_dividas.sql` e clique em **Run**. Se aparecer "already exists", já rodou.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Dívidas > cadastre R$ 1.000 em 4x de R$ 275 recebidos na conta corrente. O saldo da conta sobe R$ 1.000 e a dívida mostra "Falta pagar R$ 1.000,00". Pague a 1ª: a dívida cai para R$ 750 e a despesa do mês é de R$ 25.

# Fase 4 (parte 1): Investimentos

## O que chegou

- **Investimentos** (PF e CNPJ, no Menu): carteira com ações, FIIs, ETFs, renda fixa, Tesouro e cripto.
- **Primeiro passo:** cadastre a **instituição** (corretora ou banco onde o investimento fica). Depois cadastre o **ativo** (nome, código opcional, tipo).
- **Comprar / aportar:** abra o ⋯ do ativo > Comprar. Informe quantidade, preço e taxas (opcional), e a conta de onde sai o dinheiro. **Não é despesa**: vira investimento. As taxas entram no custo e no preço médio.
- **Preço médio:** cada compra soma ao custo. Vender não muda o preço médio.
- **Vender / resgatar:** o app mostra antes o lucro ou prejuízo. **Lucro conta como receita e prejuízo como despesa.** Se vender pelo mesmo valor do custo, é só transferência.
- **Cotação:** você informa o preço atual quando quiser ("Atualizar cotação"). O valor de mercado é quantidade x cotação. Sem cotação, vale o custo. É uma **estimativa**.
- **Renda fixa e Tesouro:** lance quantidade 1 e preço = valor aplicado. Para ver o rendimento, use "Atualizar valor atual".
- **Desfazer:** só a operação mais recente de cada ativo (assim o preço médio não fica errado). Operação não se edita.
- **Painel:** mostra **Patrimônio líquido** = contas + investimentos − dívidas e cartões. O "Saldo nas contas" não inclui mais investimentos.
- Limites desta parte: as operações precisam ser lançadas em ordem de data. Rendimentos de FIIs e simulador chegaram na parte 2 (abaixo); gráfico de evolução do patrimônio fica para depois.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261209000001_fase4_investimentos.sql` e clique em **Run**. Se aparecer "already exists", já rodou.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Investimentos > cadastre uma instituição e um ativo. Compre 10 unidades a R$ 10,00. Veja o preço médio e o valor. Atualize a cotação para R$ 11,00 e veja o ganho. Confira o Patrimônio líquido no Painel.

# Fase 4 (parte 2): rendimentos de FIIs e simulador de aporte

## O que chegou

- **Lançar rendimento:** Investimentos > ⋯ do ativo > **Lançar rendimento**. Informe o **valor por cota** (ex.: 0,09), a data do pagamento e a conta onde cai. Se deixar "cotas que recebem" vazio, o app usa as cotas que você tem hoje. Total = cotas x valor por cota.
- **Já recebi** vira **receita** na hora (categoria "Rendimentos"). **Anunciado (a receber)** fica pendente e só entra no saldo quando você marcar como recebido em Lançamentos.
- Rendimento **não muda o custo nem o preço médio** do investimento.
- **Dividend yield 12 meses:** aparece em cada ativo que tem rendimentos. Conta = soma do valor por cota dos últimos 12 meses ÷ cotação atual (a que você informou). É **estimativa**: o passado não garante o futuro.
- **Simulador de aporte:** informe ativo, verba e preço. Mostra quantas cotas inteiras dá para comprar, a sobra, o novo preço médio, quanto o ativo pesaria na carteira e uma renda mensal estimada. É só uma conta, **não é recomendação**.
- Para apagar um rendimento, apague o lançamento dele em Lançamentos.
- Fica para depois: gráfico de evolução do patrimônio (precisa guardar o valor mês a mês).

## Como atualizar (2 passos)

1. **SQL, uma vez** (precisa do SQL de investimentos já rodado): Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261210000001_fase4_proventos.sql` e clique em **Run**. Se aparecer "already exists", já rodou.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: num FII com 100 cotas, lance rendimento de R$ 0,09 por cota. Entram R$ 9,00 de receita na conta. Lance outro como "Anunciado": o saldo não muda até marcar como recebido.
