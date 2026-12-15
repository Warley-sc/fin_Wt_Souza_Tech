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

| Comando         | Para que serve                       |
| --------------- | ------------------------------------ |
| `npm run dev`   | abrir o app para desenvolver         |
| `npm run build` | gerar a versão final na pasta `dist` |
| `npm run check` | segurança, tipos, lint e testes      |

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
  - _Cartão de crédito_: escolha o cartão e as parcelas. O app calcula a fatura em que cai cada parcela (compra até o dia do fechamento entra na fatura do mês).
  - _Parcelado sem cartão_: PIX, boleto ou dinheiro em várias vezes. Você informa o vencimento da 1ª parcela.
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
- Limites desta parte: as operações precisam ser lançadas em ordem de data. Rendimentos de FIIs e simulador chegaram na parte 2 (abaixo); gráfico de evolução do patrimônio chegou na parte 3 (abaixo).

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

# Fase 4 (parte 3): evolução do patrimônio

## O que chegou

- No **Painel**, o gráfico **Evolução do patrimônio** (contas + investimentos − dívidas), em PF, CNPJ ou consolidado.
- O app guarda **uma foto por dia** quando você abre o Painel. Rodar de novo no mesmo dia só atualiza a foto, não duplica.
- O gráfico aparece a partir do **segundo dia** de uso. Não existe histórico de antes de hoje: ele começa a ser construído agora.
- Dias em que você não abriu o app ficam sem foto; a linha liga os dias que existem.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261211000001_fase4_evolucao.sql` e clique em **Run**. Se aparecer "already exists", já rodou.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: abra o Painel. Amanhã, abra de novo e o gráfico aparece com dois pontos.

# Fase 5: compras e bens

## O que chegou

- **Compras e bens** (PF e CNPJ, no Menu): inventário com nome, tipo, data e valor da compra, número de série, estado, garantia, anotações e valor de revenda.
- **Pagamento sem lançar duas vezes.** Ao cadastrar o bem, escolha:
  - **Criar a despesa agora:** o app lança a despesa da compra na conta que você escolher.
  - **Já lancei a despesa:** o bem se liga a uma despesa que já existe (a lista mostra só as que ainda não têm bem). Nada é lançado de novo.
  - **Não lançar:** o bem fica só no inventário.
    Uma despesa serve a um bem só. Se comprou dois itens numa nota, cadastre os dois e ligue um a cada despesa, ou crie despesas separadas.
- **Garantia:** o app mostra quantos dias faltam e avisa em amarelo quando faltam 60 dias ou menos, e em vermelho quando venceu.
- **Documentos:** a nota e a garantia são os comprovantes da despesa ligada. Abra o ⋯ do bem para enviar ou ver. Sem despesa ligada, não há onde guardar o arquivo.
- **Manutenção:** registre o que foi feito, a data e o custo. O custo é só uma anotação; se pagou, lance a despesa em Lançamentos.
- **Vender:** informe valor e data. "Lançar como receita" coloca o valor da venda na conta (categoria "Venda de bens"). "Só marcar como vendido" não mexe em dinheiro.
- **Apagar bem** não apaga a despesa da compra.
- **Painel:** mostra "Bens (revenda estimada)" **fora do patrimônio líquido**. A revenda é uma **estimativa sua**.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261212000001_fase5_bens.sql` e clique em **Run**. Se aparecer "already exists", já rodou.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Compras e bens > cadastre "Notebook" de R$ 3.000,00 com "Criar a despesa agora". O saldo da conta cai R$ 3.000 e aparece uma despesa "Compra: Notebook" em Lançamentos. Depois cadastre outro bem com "Já lancei a despesa" e confira que o saldo não muda.

# Fase 6 (parte 1): calendário, projeção e comparar PF x CNPJ

## O que chegou

- **Calendário e projeção** (PF e CNPJ, no Menu): calendário do mês com bolinhas nos dias de vencimento (vermelho = a pagar, verde = a receber). Toque num dia para ver os itens. Entram lançamentos pendentes e parcelas de cartão e dívidas ainda não pagas.
- **Projeção dos próximos 6 meses:** saldo confirmado de hoje + a receber − a pagar, mês a mês. Itens atrasados e ainda pendentes aparecem num aviso e entram no primeiro mês. Se o saldo previsto ficar negativo, o app avisa.
- A projeção é **estimativa**: só conhece o que você já lançou. Gastos futuros que ainda não existem não entram. O **saldo confirmado** (só o que foi pago ou recebido) fica separado do **previsto**.
- **Comparar PF x CNPJ** (em Geral): duas colunas com receitas, despesas, sobra, taxa de poupança, a receber, a pagar e as 5 maiores despesas, mais o total dos dois juntos. Usa o seletor de período e os mesmos totais do Painel. Taxa de poupança = (receitas − despesas) ÷ receitas, em branco se não houver receita.
- **PDF:** botão "Imprimir ou salvar em PDF" em Comparar. Na janela que abre, escolha "Salvar como PDF". Não precisa instalar nada.
- Metas chegaram na parte 2 (abaixo).

## Como atualizar (1 passo)

Não tem SQL novo. Extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: crie uma despesa pendente com vencimento no fim do mês e abra Calendário e projeção. O dia fica marcado e o saldo previsto do mês cai nesse valor. Depois marque como paga: ela sai do calendário e o saldo confirmado cai.

# Fase 6 (parte 2): metas

## O que chegou

- **Metas** (PF e CNPJ, no Menu): nome, valor da meta e, se quiser, uma data.
- **Como acompanhar:** ou você atualiza à mão quanto já guardou ("Atualizar valor"), ou a meta acompanha uma conta (poupança, carteira etc.) e o progresso é o saldo dela. Em conta de investimento, vale o valor investido (custo), não a cotação de hoje.
- Cada meta mostra a barra de progresso, quanto falta e, com data, **quanto guardar por mês** (restante ÷ meses até a data, arredondado para cima). Isso é **estimativa**, e o cálculo está escrito na tela.
- Meta batida fica marcada; prazo vencido e meta não batida aparece como "prazo passou".
- Dá para desativar, reativar e apagar. Calendário e Metas têm o botão de imprimir ou salvar em PDF.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261213000001_fase6_metas.sql` e clique em **Run**. Se aparecer "already exists", já rodou.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Metas > crie "Viagem" de R$ 5.000,00 até daqui a 5 meses, com R$ 500,00 já guardados. Deve mostrar "Faltam R$ 4.500,00" e cerca de R$ 900,00 por mês. Depois atualize o valor guardado e veja a barra mudar.

# Fase 7: backup e restauração

## O que chegou

- **Uso e backup** (em Geral, no Menu):
  - **Baixar backup:** gera um arquivo `wt-financas-backup-AAAA-MM-DD.json` com todos os seus dados (PF e CNPJ). Antes de salvar, o app confere que todos os lançamentos somam zero e que o saldo de cada conta bate.
  - **Conferir um backup:** escolha um arquivo e o app diz se ele está íntegro, sem gravar nada.
  - **Restaurar:** só funciona numa conta **vazia** (sem lançamentos nem outros dados), por exemplo num projeto novo do Supabase. Se qualquer saldo não bater depois de restaurar, nada é gravado. As contas, categorias e meios de pagamento iniciais são trocados pelos do arquivo.
  - **Uso do plano gratuito:** quanto do banco (500 MB) e dos comprovantes (1 GB) você usou.
- O arquivo **não é criptografado**. Guarde num lugar seguro.
- **Fotos e PDFs dos comprovantes não vão dentro do backup.** Se um dia precisar de um projeto novo, os arquivos de comprovantes precisam ser baixados à parte em Comprovantes.
- Arquivar meses antigos não foi feito: no uso pessoal o banco cresce poucos MB por ano, então não compensa a complexidade. Dá para fazer depois se um dia precisar.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261214000001_fase7_backup.sql` e clique em **Run**. Se aparecer "already exists", já rodou. O backup precisa de **todos** os SQLs das fases anteriores já rodados.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Uso e backup > Baixar backup. Depois escolha o mesmo arquivo em "Conferir ou restaurar" e veja "Arquivo íntegro". **Não clique em Restaurar** na sua conta de uso: ela tem dados e o app vai recusar, de propósito.

## Como restaurar de verdade (num projeto novo)

1. Crie um projeto novo no Supabase e rode todos os SQLs de `supabase/migrations`, na ordem das datas no nome.
2. Crie seu usuário (Authentication > Users) e atualize o `.env` com a URL e a chave do projeto novo.
3. Entre no app, vá em Uso e backup, escolha o arquivo e restaure.

# Fase 8 (parte 1): contas fixas (recorrências)

## O que chegou

- **Contas fixas** (PF e CNPJ, no Menu): cadastre aluguel, internet, salário e o que se repete. Escolha se é despesa ou receita, valor, conta, categoria (opcional), se repete toda semana, todo mês ou todo ano, a primeira data e, se quiser, quando termina.
- **Sem agendador:** ao abrir o Painel, o app cria os lançamentos dos **próximos 35 dias** como **pendentes**. Eles aparecem em Lançamentos e no Calendário, e você marca como pago ou recebido quando acontecer. Só aí o saldo muda.
- **Sem repetir:** cada data é criada uma única vez, mesmo abrindo o app várias vezes ou em dois aparelhos.
- **Datas:** dia 31 vira o último dia dos meses mais curtos (31/01, 28/02, 31/03). Se a primeira data já passou, o app começa na próxima data de hoje em diante e **não cria lançamentos atrasados**.
- **Mudar valor** vale para as próximas. O que já foi criado como pendente fica com o valor antigo; edite em Lançamentos se precisar.
- **Pausar** para de criar; **Reativar** cria o que faltar. **Apagar** a conta fixa não apaga os lançamentos já criados.
- As contas fixas entram no **backup**. Backups antigos (da versão 0.13) continuam valendo.

## Como atualizar (2 passos)

1. **SQL, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261215000001_fase8_recorrencias.sql` e clique em **Run**. Se aparecer "already exists", já rodou. Depois dele, o backup passa a exigir esta tabela, então rode antes de baixar o próximo backup.
2. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

Teste: Contas fixas > crie "Internet" de R$ 120,00, mensal, começando hoje. Abra Lançamentos: aparecem dois lançamentos pendentes (hoje e daqui a um mês). Abra de novo o Painel e confira que não duplicou. Marque o de hoje como pago e veja o saldo cair R$ 120,00.

# Fase 8 (parte 2): segurança, 2FA, apagar tudo e acabamento

## O que chegou

- **Auditoria de segurança automática** (testes que rodam a cada alteração): toda tabela tem RLS ligado e forçado e política amarrada ao seu usuário; quem não está logado não tem acesso a nada; as listas calculadas (views) respeitam o seu acesso; nenhuma linha pode mudar de dono; a chave `service_role` não existe no app. A auditoria achou duas arestas pequenas (listas com permissão de escrita herdada e uma função interna aberta). O SQL 20261216 fecha as duas. Nenhum dado seu muda.
- **2FA (código do app autenticador):** em Configurações > Segurança. Depois de ativado, ao entrar o app pede o código de 6 números. E o banco também exige: sem o código, nem a senha sozinha abre os dados, mesmo pela API direta. Quem não ativar não muda nada.
- **Apagar tudo:** em Configurações. Apaga todos os dados do app e os comprovantes, mantém o seu login e volta às contas e categorias iniciais. Exige digitar APAGAR TUDO. **Baixe um backup antes.**
- **Carregamento mais rápido:** cada tela carrega só quando aberta.
- **Conferência de todas as telas:** abri as 33 telas (PF, CNPJ e Geral) e não há botão do menu levando a tela vazia, em construção ou com erro.
- **Instalar no celular:** o app tem ícone, nome e modo de tela cheia. No Chrome do Android: menu ⋮ > Instalar app. No iPhone (Safari): Compartilhar > Adicionar à Tela de Início. Ele precisa de internet para abrir; não funciona offline.
- Não existem dados de exemplo no app. Se um dia quiser testar sem risco, crie outro projeto no Supabase.

## Como atualizar (3 passos)

1. **SQL de segurança, uma vez:** Supabase > SQL Editor > New query (vazia). Cole `supabase/migrations/20261216000001_fase8_seguranca.sql` e clique em **Run**.
2. **SQL do 2FA e Apagar tudo, uma vez:** outra query vazia. Cole `supabase/migrations/20261217000001_fase8_2fa_apagar.sql` e clique em **Run**. Sem o 2FA ativado, isso não muda nada no uso.
3. **Arquivos:** extraia o zip e copie o conteúdo de `wt-financas` por cima do projeto. Sem `npm install`. Depois `npm run dev`.

## Como ativar o 2FA

1. No Supabase, confira em Authentication > Sign In / Providers que o **MFA (TOTP)** está ligado. Em projetos novos já vem ligado.
2. No app: Configurações > Segurança: 2FA > **Ativar 2FA**. Leia o QR code no app autenticador (Google Authenticator, Authy, 1Password...) e digite o código de 6 números.
3. **Guarde a chave** que aparece junto do QR code num lugar seguro.
4. Teste: saia do app e entre de novo. Ele deve pedir o código.

**Se perder o celular do autenticador:** Supabase > Authentication > Users > seu usuário > remover o fator de autenticação. Depois você entra só com a senha.

Tabelas novas que forem criadas no futuro precisam da mesma regra do 2FA. Os testes do projeto avisam se alguma ficar de fora.

## Limitações conhecidas (o que o app não faz)

- Não paga parte de uma fatura de cartão; pague a fatura inteira ou lance como parcela.
- Operações de investimento precisam ser lançadas em ordem de data, e só a mais recente de cada ativo pode ser desfeita.
- Cotações e rendimentos são informados por você (sem busca automática).
- O backup não inclui as fotos e PDFs dos comprovantes.
- O app precisa de internet.

## Ajuste visual (0.15.1)

Sem SQL. Só copie os arquivos por cima e rode `npm run dev`. Cartões agora aparecem como cartão de crédito (nome, dias e fatura atual, sem número) e a barra de rolagem fica na borda da janela.

## Menu enxuto (0.16.0)

Sem SQL. Copie os arquivos por cima e rode `npm run dev`.

- Topo: Menu, escolha PF / PJ / Geral, logo, botão liga/desliga do tema escuro e engrenagem (Configurações).
- O menu lista só as telas da visão escolhida. "Sair" fica dentro de Configurações.
- Todas as opções de Configurações agora são botões liga/desliga.

## Ícones no topo (0.16.1)

Sem SQL. Menu, PF e PJ viram ícones em círculos. "Geral" fica dentro do menu.

## Fatura no cartão (0.16.2)

Sem SQL. O desenho do cartão agora mostra a **fatura atual** (a próxima a vencer, com a data) e, separado, o **total em aberto** (todas as parcelas que faltam).

## Cartão de débito e gráfico (0.17.0)

Sem SQL. Copie os arquivos por cima e rode `npm run dev`. Em Cartões aparece um cartão de débito por conta bancária (saldo da conta) e o gráfico Crédito x débito dos últimos 6 meses.

## Dinheiro em espécie (0.17.1)

Sem SQL. Em Cartões aparece a carteira (dinheiro em mãos) e o gráfico ganhou a barra "Dinheiro".

## Publicar na Vercel (0.17.2)

O arquivo `vercel.json` já cuida das rotas. Passo a passo no chat.
