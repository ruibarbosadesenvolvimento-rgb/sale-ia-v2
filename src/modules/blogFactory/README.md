# Blog Factory IA

Módulo editorial para descobrir pautas em RSS/Atom, gerar rascunhos originais, revisar e encaminhar conteúdo aprovado ao WordPress como rascunho.

## Recursos
- Descoberta manual e agendada por RSS/Atom; exige feeds explicitamente configurados em `BLOG_FACTORY_FEEDS`.
- Deduplicação de pautas por URL e título.
- Priorização heurística por recência (não mede visualizações nem viralização real).
- Persistência de pautas e artigos via Prisma/SQLite.
- Geração de artigo original pelo gerenciador central de provedores de IA, com fallback conforme `AI_PROVIDER_ORDER`.
- Ciclo periódico opcional, limite de artigos por ciclo e proteção contra ciclos sobrepostos.
- Painel em `/blog-factory.html`.
- API administrativa protegida por `x-sale-ia-admin-key`.
- Aprovação editorial explícita e integração WordPress REST que cria somente posts `draft`.

## Configuração
- `SALE_IA_ADMIN_KEY`: chave administrativa já usada pelo Sale-IA v2.
- `BLOG_FACTORY_FEEDS`: URLs de feeds RSS/Atom separados por vírgula, ponto e vírgula ou quebra de linha (obrigatório para pesquisa).
- `BLOG_FACTORY_AUTORUN_ENABLED=true`: inicia pesquisa periódica ao iniciar o servidor.
- `BLOG_FACTORY_INTERVAL_MS=21600000`: intervalo padrão de 6 horas; mínimo de 1 minuto e máximo de 7 dias. O scheduler só inicia quando `BLOG_FACTORY_AUTORUN_ENABLED=true`.
- `BLOG_FACTORY_AI_ENABLED=true`: ativa geração de rascunhos durante o ciclo.
- `AI_PROVIDER_ORDER`: ordem de preferência compartilhada pelo SALE-IA (por exemplo `gemini,groq,ollama,openai`).
- Configure as credenciais dos provedores escolhidos (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`); Ollama requer `OLLAMA_ENABLED=true` e Qwen requer `QWEN_ENABLED=true`.
- `AI_PROVIDER_FALLBACK_ENABLED=true`: permite tentar o próximo provedor quando o atual falhar. O status do Blog Factory lista apenas provedores disponíveis, sem expor chaves.
- `BLOG_FACTORY_MAX_ARTICLES_PER_CYCLE=3`: limite por ciclo (1–10).
- WordPress: `BLOG_FACTORY_WORDPRESS_URL`, `BLOG_FACTORY_WORDPRESS_USERNAME`, `BLOG_FACTORY_WORDPRESS_APP_PASSWORD`.

## Rotas
- `GET /api/blog-factory/health`
- `GET /api/blog-factory/status`
- `POST /api/blog-factory/research`
- `POST /api/blog-factory/run-cycle`
- `GET /api/blog-factory/topics`
- `POST /api/blog-factory/topics/:id/generate`
- `GET /api/blog-factory/articles`
- `POST /api/blog-factory/articles/draft`
- `PATCH /api/blog-factory/articles/:id`
- `POST /api/blog-factory/articles/:id/approve`: aprovação humana explícita após checagens mínimas.
- `POST /api/blog-factory/articles/:id/publish`: nome legado; requer estado `APPROVED` e envia como rascunho WordPress, não publica publicamente.

Todas as rotas, exceto health, exigem `x-sale-ia-admin-key`.

## Integridade editorial
O sistema não clona nem reproduz artigos completos. Os feeds servem como sinal de descoberta e contexto limitado; o texto gerado deve ser original. A aprovação automatizada verifica apenas critérios técnicos mínimos (título, tamanho e URL de fonte), não a veracidade dos fatos. Uma pessoa deve revisar fatos, direitos de uso e contexto. O WordPress recebe apenas rascunhos. A página não armazena a chave administrativa em armazenamento persistente.

## Validação
Executar `npx prisma validate`, `npx prisma migrate deploy`, `npx prisma generate`, `npm run typecheck`, `npm run build`, `npm test -- --runInBand --forceExit` e Guardian na branch atual. Não executar `prisma migrate reset`. Não mesclar em `main` antes de CI verde e teste local.
