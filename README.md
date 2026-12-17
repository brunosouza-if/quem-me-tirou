# Operação: Quem Me Tirou?

Amigo secreto da família: 12 pessoas, 6 pares, PERGUNTA (verde) × RESPOSTA (vermelho).

## Como é feito
- **Site**: HTML/CSS/JS puro em `docs/` (sem build). Publicado no GitHub Pages.
- **Banco**: Supabase (Postgres). Tudo em `supabase/schema.sql`.
  - As tabelas ficam no schema `qmt`, com RLS ligado e **sem acesso público**.
  - O site só chama funções `public.qmt_*` (SECURITY DEFINER) que devolvem o mínimo:
    contador, a ficha de quem tem o código, e o painel para quem tem sessão de admin.
  - Sorteio no banco, transacional (trava a linha de config) e idempotente.
  - PIN com bcrypt (`pgcrypto`), sessão de 48 h, rate limit por IP em cadastro, consulta e login.

## Variáveis (o único lugar)
`docs/config.js`
```js
window.QMT_CONFIG = {
  url: 'https://SEU-PROJETO.supabase.co/rest/v1',
  key: 'chave anon / publishable'   // pública por natureza. NUNCA a service_role/secret
};
```

## Rodar / publicar
1. Supabase → SQL Editor → cola `supabase/schema.sql` → Run. (Rodar de novo zera o jogo, inclusive o PIN.)
2. Preenche `docs/config.js` com a URL do projeto e a chave anon/publishable (Project Settings → API).
3. Publica a pasta `docs/` (GitHub Pages: Settings → Pages → branch `main`, pasta `/docs`).
4. Local: `npx serve docs` (ou qualquer servidor estático).

## Telas
- `/` — início, ficha em 3 etapas, "Já preenchi" (código privado).
- `/admin/` — painel com PIN.
