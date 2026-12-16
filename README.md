# Kerber Controle Financeiro

Sistema privado da Kerber Imóveis para controle de vendas, comissões previstas e notas fiscais.

## Arquitetura

- **GitHub Pages:** hospeda a interface estática em `public/`.
- **Supabase Auth:** login, sessão e gerenciamento de credenciais dos administradores.
- **Supabase Edge Function `financeiro-api`:** API e regras de negócio.
- **Supabase PostgreSQL:** dados no schema privado `financeiro`.
- **Supabase Storage:** poderá ser usado futuramente para anexos de notas fiscais.

O sistema não depende de Render, Node.js/Express ou de um banco PostgreSQL externo. O projeto Supabase utilizado é `kerber-indicadores-comerciais`; os dados financeiros permanecem isolados no schema `financeiro`. Não adicionar esse schema aos schemas expostos pelo PostgREST: a Edge Function acessa o banco diretamente pelo segredo interno `SUPABASE_DB_URL`.

## Funcionalidades atuais

- Acesso exclusivo de administradores autorizados.
- Quatro imobiliárias fixas: Canoas, Porto Alegre, Porto Alegre ZS e Viamão.
- Vendas manuais, comissão bruta automática com override, imposto previsto percentual e comissão líquida prevista.
- Até duas notas fiscais por venda, cada uma com fluxo independente.
- Confirmação manual de pagamento com data de recebimento.
- Auditoria interna das operações administrativas, sem exibição no painel.
- Cadastro e desativação de administradores por administradores ativos.

## Primeiro administrador

O projeto ainda não tinha administradores nem usuários Auth quando a migração começou. Para habilitar o primeiro acesso:

1. No Supabase Dashboard, abra **Authentication → Users → Add user**.
2. Crie o primeiro usuário com o e-mail e uma senha forte (mínimo 12 caracteres) e confirme o e-mail.
3. No SQL Editor do mesmo projeto, execute o comando abaixo, substituindo nome e e-mail pelos dados usados no Auth:

```sql
INSERT INTO financeiro.administrators (name, email, auth_user_id)
SELECT 'Nome do administrador', lower(email), id
FROM auth.users
WHERE lower(email) = lower('admin@kerberimoveis.com')
ON CONFLICT (auth_user_id) DO NOTHING;
```

Depois disso, o administrador poderá entrar no site e cadastrar os demais pela aba **Administradores**. Não existe cadastro público. Um usuário Auth que não esteja vinculado a um registro ativo em `financeiro.administrators` não tem acesso à API financeira.

## Publicação no GitHub Pages

O workflow `.github/workflows/pages.yml` publica automaticamente o conteúdo da pasta `public/` quando há alterações na branch `main`. Nas configurações do repositório, em **Settings → Pages**, selecione **GitHub Actions** como fonte, se ainda não estiver configurado.

URL esperada: https://kerberimoveis.github.io/kerber-controle-financeiro/

## Edge Function

A função `financeiro-api` está implantada no projeto Supabase com validação JWT habilitada. Ela utiliza as variáveis internas padrão do Supabase, incluindo `SUPABASE_DB_URL` e a chave secreta do projeto, que nunca são incluídas no frontend ou no GitHub.

## Desenvolvimento e testes

Os testes locais de regras financeiras usam Node.js:

```bash
npm test
```

O backend de produção é executado pelo Supabase Edge Runtime (Deno), não pelo Node.js.
