# Publicação no Cloudflare Pages

O frontend do Kerber Controle Financeiro é um site estático em HTML, CSS e JavaScript, localizado em `public/`. Não há etapa de compilação.

## Configuração do projeto

1. Entre no painel Cloudflare: https://dash.cloudflare.com/
2. Abra **Workers & Pages** e escolha **Create application**.
3. Selecione **Pages** e **Import an existing Git repository**.
4. Conecte o GitHub e autorize o acesso ao repositório privado `kerberimoveis/kerber-controle-financeiro`.
5. Escolha o repositório e configure:

| Campo | Valor |
|---|---|
| Project name | `kerber-financeiro` |
| Production branch | `main` |
| Framework preset | `None` |
| Root directory | `/` (raiz do repositório) |
| Build command | deixar em branco |
| Build output directory | `public` |

6. Clique em **Save and Deploy**.

O Cloudflare Pages fornecerá um endereço `https://<nome-do-projeto>.pages.dev`.

## Como o sistema funciona

- O Cloudflare Pages hospeda somente os arquivos estáticos do frontend.
- Supabase Auth continua responsável pelo login e pelas sessões.
- A Edge Function `financeiro-api` continua responsável pelas operações e regras de negócio.
- O banco PostgreSQL do Supabase continua armazenando todos os dados financeiros no schema privado `financeiro`.

Não cadastre chaves secretas do Supabase nas variáveis do frontend. O HTML já utiliza somente a chave publicável do Supabase e chama a Edge Function com a sessão autenticada.

## Verificação antes de trocar o endereço oficial

1. Abra o endereço `.pages.dev`.
2. Confirme que a tela de login carrega sem erro.
3. Entre com uma conta administradora.
4. Teste consulta de vendas, cadastros, notas fiscais e configurações.
5. Confirme que salvar uma alteração persiste no Supabase.
6. Só depois de validar, configure um domínio personalizado (se desejado) e atualize o endereço oficial compartilhado com a equipe.

## Observações

- O repositório é privado; a integração do Cloudflare precisa receber autorização para acessá-lo na organização GitHub `kerberimoveis`.
- Mantenha o Netlify ativo durante a validação para permitir retorno imediato, se necessário.
- Não é necessário migrar banco, usuários, senhas, Edge Functions ou dados.
- Cada commit enviado à branch `main` dispara uma nova publicação no Cloudflare Pages após a integração Git.
