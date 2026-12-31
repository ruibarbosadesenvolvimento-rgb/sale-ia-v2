# Blog Factory — operação e homologação

## O que está implementado

- Descoberta de tópicos em feeds RSS/Atom configurados em `BLOG_FACTORY_FEEDS`.
- Geração de artigos em português por provedores de IA disponíveis no `aiProviderManager`.
- Parsing JSON tolerante a cercas Markdown e validação/sanitização do HTML editorial.
- Persistência de tópicos e artigos no Prisma.
- Revisão humana, aprovação, envio como rascunho WordPress e publicação pública em uma etapa separada.
- Proteções de URL, limite de tamanho/tempo para feeds, rejeição de redirecionamentos WordPress e prevenção de duplicidade por slug.

## Configuração

No ambiente do servidor:

- `SALE_IA_ADMIN_KEY`: chave administrativa obrigatória.
- `BLOG_FACTORY_FEEDS`: URLs RSS/Atom separadas por vírgula, ponto e vírgula ou quebra de linha.
- `BLOG_FACTORY_AI_ENABLED=true`: habilita geração no ciclo automático.
- `BLOG_FACTORY_AUTORUN_ENABLED=true`: habilita scheduler; desligado por padrão.
- `BLOG_FACTORY_INTERVAL_MS=21600000`: intervalo (mínimo 60 segundos, máximo 7 dias).
- `BLOG_FACTORY_MAX_ARTICLES_PER_CYCLE=3`: limite por ciclo (1–10).
- `BLOG_FACTORY_WORDPRESS_URL=https://seu-dominio`
- `BLOG_FACTORY_WORDPRESS_USERNAME` e `BLOG_FACTORY_WORDPRESS_APP_PASSWORD`: usuário WordPress e Application Password.
- Configure ao menos um provedor de IA suportado pelo `aiProviderManager`. Para usar Meta Muse Spark como primeira opção, configure `META_MODEL_API_KEY` e mantenha `meta` no início de `AI_PROVIDER_ORDER`; a sessão do Muse para Windows não substitui essa chave de API.
- O gate de qualidade exige no mínimo 400 palavras no corpo do artigo; o prompt solicita aproximadamente 600 palavras. Artigos abaixo do limite não são salvos e o tópico volta para DISCOVERED.

Aplique migrations e gere o cliente Prisma antes de iniciar o backend.

## Fluxo de operação

1. Consultar `GET /api/blog-factory/health` para status sem autenticação.
2. Consultar `GET /api/blog-factory/status` com header `x-sale-ia-admin-key`.
3. Executar `POST /api/blog-factory/research` para buscar tópicos.
4. Consultar `GET /api/blog-factory/topics` e escolher os tópicos.
5. Gerar artigo por `POST /api/blog-factory/topics/:id/generate`.
6. Revisar e editar via `GET /api/blog-factory/articles` e `PATCH /api/blog-factory/articles/:id`.
7. Aprovar via `POST /api/blog-factory/articles/:id/approve`.
8. Enviar ao WordPress como rascunho via `POST /api/blog-factory/articles/:id/publish`.
9. Conferir o rascunho no WordPress. Só então usar `POST /api/blog-factory/articles/:id/publish-live` para publicação pública.

Todas as rotas, exceto `/health`, exigem `x-sale-ia-admin-key`.

## Limites de produção

- A descoberta depende de feeds acessíveis e válidos; não equivale a busca abrangente na web.
- O conteúdo gerado por IA precisa de revisão editorial, factual, de direitos autorais e SEO.
- O WordPress precisa aceitar Application Passwords e REST API.
- A publicação pública é uma ação separada e explícita. Não habilitar publicação sem revisão.
- DNS/hostnames de feeds devem ser controlados pela operação; feeds fornecidos por terceiros não devem ser tratados como fontes confiáveis automaticamente.

## Homologação

- [ ] Health e status respondem.
- [ ] Pelo menos um feed real é lido e cria tópicos.
- [ ] Um artigo é gerado e salvo como DRAFT.
- [ ] HTML perigoso é removido.
- [ ] Aprovação bloqueia artigos incompletos.
- [ ] WordPress recebe o artigo como draft.
- [ ] Publicação live só ocorre após aprovação e confirmação do rascunho.
- [ ] Repetir a mesma operação não cria posts duplicados.
