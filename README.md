# Kerber Controle Financeiro

Sistema da Kerber Imóveis para controle administrativo de vendas, comissões previstas e notas fiscais.

## Hospedagem e arquitetura

- **GitHub Pages:** hospeda os arquivos estáticos do frontend, publicados a partir de `public/` por GitHub Actions.
- **Supabase Auth:** login, sessão e gerenciamento de credenciais dos administradores.
- **Supabase Edge Function `financeiro-api`:** API e regras de negócio.
- **Supabase PostgreSQL:** dados no schema privado `financeiro`.

O GitHub Pages publica somente a interface. Autenticação, API e dados permanecem no Supabase. O projeto Supabase utilizado é `kerber-indicadores-comerciais`; os dados financeiros permanecem isolados no schema privado `financeiro`. Não adicionar esse schema aos schemas expostos pelo PostgREST: a Edge Function acessa o banco diretamente pelo segredo interno `SUPABASE_DB_URL`.

## Publicação

O workflow `.github/workflows/pages.yml` publica automaticamente o conteúdo de `public/` quando há alterações nessa pasta na branch `main`.

Na primeira configuração:
1. Abra **Settings → Pages** no repositório.
2. Em **Build and deployment → Source**, selecione **GitHub Actions**.
3. Em **Settings → Actions → General**, confirme que as permissões necessárias para executar Actions estão habilitadas.
4. Acompanhe a execução em **Actions**. Quando concluir com sucesso, o endereço será:
   `https://kerberimoveis.github.io/kerber-controle-financeiro/`

## Funcionalidades

- Acesso exclusivo de administradores autorizados.
- Quatro imobiliárias fixas: Canoas, Porto Alegre, Porto Alegre ZS e Viamão.
- Vendas manuais, comissão bruta automática com override, imposto previsto percentual e comissão líquida prevista.
- Até duas notas fiscais por venda, cada uma com fluxo independente.
- Confirmação manual de pagamento com data de recebimento.
- Repasses de notas recebidas ao corretor, agenciador, gerente e diretor, calculados sobre o valor líquido; quando há agenciador, corretor e agenciador dividem 50% do líquido na proporção de 2/3 e 1/3. Os percentuais padrão são gravados no recebimento e podem ser ajustados por nota.
- Adiantamentos vinculados a uma nota ou avulsos, com juros, saldo devedor, descontos automáticos nos repasses e opção de adiar a cobrança para o próximo repasse.
- Cadastro dos responsáveis por repasses e histórico de adiantamentos.
- Auditoria interna das operações administrativas.
- Cadastro e desativação de administradores por administradores ativos.


## Integridade do banco de dados

O arquivo `schema.sql` é o bootstrap inicial do projeto e **não representa sozinho a estrutura atual de produção**. O banco ativo recebeu migrações posteriores, incluindo empreendimentos, agenciadores, configurações, responsáveis por repasses e adiantamentos. As migrations de 23/12/2026 para repasse do agenciador, índices de chaves estrangeiras e hardening de funções estão versionadas em `supabase/migrations/`. As migrations históricas anteriores ainda precisam ser recuperadas e versionadas antes de usar o bootstrap para recriar um ambiente completo.

Não execute `schema.sql` isoladamente para reconstruir uma instalação atual nem remova tabelas/colunas de produção com base nele. O schema privado `financeiro` continua sendo acessado exclusivamente pelo backend.

## Primeiro administrador

Se ainda não houver um administrador vinculado, no Supabase Dashboard:

1. Abra **Authentication → Users → Add user**.
2. Crie o usuário com o e-mail desejado e uma senha forte e confirme o e-mail.
3. No SQL Editor do mesmo projeto, execute o comando abaixo, substituindo nome e e-mail:

```sql
INSERT INTO financeiro.administrators (name, email, auth_user_id)
SELECT 'Nome do administrador', lower(email), id
FROM auth.users
WHERE lower(email) = lower('admin@kerberimoveis.com')
ON CONFLICT (auth_user_id) DO NOTHING;
```

Depois disso, o administrador poderá entrar no site e cadastrar os demais pela aba **Administradores**. Não existe cadastro público. Um usuário Auth que não esteja vinculado a um registro ativo em `financeiro.administrators` não tem acesso à API financeira.

## Segurança

A Edge Function usa segredos configurados no Supabase, incluindo `SUPABASE_DB_URL` e a chave secreta do projeto. Esses valores não devem ser colocados no frontend nem no GitHub. O frontend utiliza somente a chave publicável do Supabase; o acesso aos dados é validado pela API e pelas permissões do administrador.

## Desenvolvimento e testes

Os testes locais de regras financeiras usam Node.js:

```bash
npm test
```

O backend de produção é executado pelo Supabase Edge Runtime (Deno).

## Regra de experiência do usuário: ações demoradas

Toda ação assíncrona que possa demorar deve apresentar feedback visual imediato de processamento, confirmação de sucesso ou mensagem de erro amigável. Enquanto estiver em andamento, desabilitar o botão de envio e impedir solicitações duplicadas; restaurar o controle ao finalizar, inclusive em caso de falha. Não exibir mensagens técnicas ao usuário. Aplicar esta regra também às novas funcionalidades.
