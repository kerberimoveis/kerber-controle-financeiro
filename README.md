# Kerber Controle Financeiro

Aplicação privada para controle de vendas, comissões previstas e notas fiscais da Kerber Imóveis.

## Escopo inicial
- Quatro imobiliárias: Canoas, Porto Alegre, Porto Alegre ZS e Viamão.
- Cadastro manual de vendas.
- Corretores vinculados à imobiliária e construtoras gerenciados em cadastros.
- Comissão bruta calculada por VGV × percentual, com possibilidade de substituição manual.
- Imposto previsto informado em percentual e calculado sobre a comissão bruta.
- Até duas notas fiscais por venda, cada uma com imposto percentual, valor líquido calculado e confirmação manual de pagamento.
- Acesso exclusivo de administradores, todos com permissões iguais.
- Auditoria interna de operações.

## Desenvolvimento
Requisitos: Node.js 20+ e o PostgreSQL do projeto Supabase `kerber-indicadores-comerciais`. O financeiro usa exclusivamente o schema privado `financeiro`; não utiliza o schema `public` nem o PostgreSQL do Render.

```bash
npm install
cp .env.example .env
# configure DATABASE_URL (connection string Supabase), SESSION_SECRET e ADMIN_BOOTSTRAP_EMAIL/ADMIN_BOOTSTRAP_PASSWORD
npm run dev
```

O primeiro administrador é criado na inicialização somente se ainda não houver administradores. Não publique credenciais reais no repositório.

## Segurança
Configure HTTPS, segredo de sessão forte e variáveis de ambiente no provedor. A aplicação não oferece cadastro público. A criação de administradores exige uma sessão administrativa válida.
