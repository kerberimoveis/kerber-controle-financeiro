# Kerber Controle Financeiro

Sistema privado da Kerber Imóveis para controle de vendas, comissões previstas e notas fiscais.

## Arquitetura

- **Cloudflare Pages:** hospeda os arquivos estáticos do frontend, publicados a partir de `public/`.
- **Supabase Auth:** login, sessão e gerenciamento de credenciais dos administradores.
- **Supabase Edge Function `financeiro-api`:** API e regras de negócio.
- **Supabase PostgreSQL:** dados no schema privado `financeiro`.

O sistema não depende de Render, GitHub Pages, Node.js/Express ou de um banco PostgreSQL externo. O Cloudflare Pages publica apenas os arquivos estáticos; autenticação, API e dados permanecem no Supabase. O repositório GitHub permanece privado. O projeto Supabase utilizado é `kerber-indicadores-comerciais`; os dados financeiros permanecem isolados no schema `financeiro`. Não adicionar esse schema aos schemas expostos pelo PostgREST: a Edge Function acessa o banco diretamente pelo segredo interno `SUPABASE_DB_URL`.

## Acesso ao sistema

URL: será fornecida pelo Cloudflare Pages após conectar o repositório e publicar o projeto. Consulte `CLOUDFLARE_PAGES.md` para as configurações exatas.

## Funcionalidades

- Acesso exclusivo de administradores autorizados.
- Quatro imobiliárias fixas: Canoas, Porto Alegre, Porto Alegre ZS e Viamão.
- Vendas manuais, comissão bruta automática com override, imposto previsto percentual e comissão líquida prevista.
- Até duas notas fiscais por venda, cada uma com fluxo independente.
- Confirmação manual de pagamento com data de recebimento.
- Auditoria interna das operações administrativas, sem exibição no painel.
- Cadastro e desativação de administradores por administradores ativos.

## Primeiro administrador

No início da migração, o schema financeiro não tinha administradores nem usuários Auth. Para habilitar o primeiro acesso:

1. No Supabase Dashboard, abra **Authentication → Users → Add user**.
2. Crie o primeiro usuário com o e-mail desejado e uma senha forte (mínimo 12 caracteres) e confirme o e-mail.
3. No SQL Editor do mesmo projeto, execute o comando abaixo, substituindo nome e e-mail pelos dados usados no Auth:

```sql
INSERT INTO financeiro.administrators (name, email, auth_user_id)
SELECT 'Nome do administrador', lower(email), id
FROM auth.users
WHERE lower(email) = lower('admin@kerberimoveis.com')
ON CONFLICT (auth_user_id) DO NOTHING;
```

Depois disso, o administrador poderá entrar no site e cadastrar os demais pela aba **Administradores**. Não existe cadastro público. Um usuário Auth que não esteja vinculado a um registro ativo em `financeiro.administrators` não tem acesso à API financeira.

## Edge Functions

- `financeiro-api`: API privada, exige JWT válido e verifica vínculo com administrador ativo.

As funções utilizam variáveis internas padrão do Supabase, incluindo `SUPABASE_DB_URL` e a chave secreta do projeto. Nenhuma chave secreta é incluída no frontend ou no GitHub.

## Desenvolvimento e testes

Os testes locais de regras financeiras usam Node.js:

```bash
npm test
```

O backend de produção é executado pelo Supabase Edge Runtime (Deno).
