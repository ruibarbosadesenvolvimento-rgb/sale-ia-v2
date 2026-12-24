# SALE-IA V2 — estado técnico por módulo

Atualizado em 2026-12-20. Percentuais são estimativas de cobertura técnica observada, não medem prontidão comercial. Integrações sem credenciais ou homologação não são consideradas operacionais.

| Módulo | Estado técnico | Estimativa técnica | Estimativa operacional | Evidência / pendências |
|---|---|---:|---:|---|
| RB Factory Sites | PRONTO PARA HOMOLOGAÇÃO | 75% | 35% | Pipeline, propostas e publicação Netlify têm testes; 21 testes RB passam. Host binding e script de túnel preparados. Falta credencial Cloudflare, validação real de domínio/publicação e homologação externa. |
| Social Media Factory | TESTES PARCIAIS | 70% | 25% | Modelos e publicação reaproveitados pelo Auto Post. Adaptadores ausentes retornam INTEGRATION_REQUIRED; nenhum post real homologado. |
| Auto Post Engine | PRONTO PARA CONFIGURAÇÃO | 85% | 30% | Job persistente, isolamento por conta, idempotência, worker independente, aprovação e reconciliação implementados; commit 9462793. Falta Redis/credenciais e homologação de cada plataforma. |
| Afiliados IA / Qwen | TESTES PARCIAIS | 55% | 15% | Templates de copy corrigidos para não inventar provas/benefícios. QWEN_API_KEY ausente; integrações de afiliados requerem credenciais e teste de cada parceiro. |
| Mercado Livre | PRONTO PARA CONFIGURAÇÃO | 65% | 10% | OAuth/API, pesquisa e sync existentes; proteção contra reatribuir pedido entre contas adicionada. App ID, secret e redirect ausentes; fluxo externo não homologado. |
| Dropshipping | EM DIAGNÓSTICO | 30% | 5% | Código e rotas existentes requerem validação por fornecedor/credenciais e fluxo real de pedido. Não foi executada compra nem integração externa. |
| Blog Factory IA | PRONTO PARA CONFIGURAÇÃO | 55% | 10% | Scheduler/publisher e testes presentes. Feeds, provedor de IA e WordPress não configurados; publicação real não verificada. |
| Factory Ebooks IA | TESTES PARCIAIS | 50% | 5% | Geração/preparação de metadados existe; removidas afirmações comerciais fabricadas e adicionados avisos de estimativa. KDP não possui integração de publicação comprovada. |
| TikTok | TESTES PARCIAIS | 45% | 5% | Fluxo de conteúdo afiliado e testes presentes. Credenciais e autorização de publicação não verificadas. |
| Checkout e PIX | TESTES PARCIAIS | 55% | 5% | Rotas e testes locais existentes. Provedor, credenciais, webhooks e liquidação real não homologados nesta execução. |
| Dashboard e autenticação | TESTES PARCIAIS | 60% | 20% | Rotas/admin e testes Jest existentes. Faltam testes ponta a ponta com configuração de produção e revisão integral de autorização por tenant. |
| Infraestrutura compartilhada | TESTES PARCIAIS | 60% | 15% | SQLite/Prisma, Redis/BullMQ, scripts e health flows existem. Redis não configurado explicitamente; backup/restauração e monitoramento em ambiente de produção não foram exercitados. |

## Alterações desta rodada

- Afiliados: geração de copies limitada e sem alegações não comprovadas; webhook Hotmart com chave única de evento, transação e proteção contra reentrega/refund duplicado. Migration aditiva criada e não aplicada.
- Mercado Livre: um pedido já associado a uma conta não pode ser reassociado por outra conta durante sincronização.
- Factory Ebooks: metadados passaram a usar fatos informados; tendências e estimativas são rotuladas como referências locais não verificadas; títulos não inserem contagens inventadas.
- RB Factory: alterações locais preexistentes foram mantidas sem misturar com as alterações dos módulos acima.

## Validação e restrições

O resultado final de Jest, typecheck, Prisma e build deve ser atualizado após a execução completa desta rodada. Nenhum banco persistente recebeu migration. Nenhuma publicação, compra, mensagem, push, merge ou deploy foi realizado. Nenhum valor de segredo deve ser incluído neste documento.

## Dependências externas ainda necessárias

OpenAI/Qwen, Mercado Livre OAuth, Cloudflare Tunnel, Redis externo/gerenciado quando aplicável, feeds e WordPress, plataformas afiliadas, Canva, gateways de pagamento e APIs de publicação social. Variáveis ausentes/configuradas são inventariadas no notebook; valores nunca são registrados.

## Medi??o automatizada do Dashboard Central ? 2026-12-22

Endpoint local autenticado `GET /dashboard/progress`; hist?rico `GET /dashboard/progress/history`. Percentuais calculados pelo servi?o a partir da exist?ncia da implementa??o, ?ltima execu??o Jest registrada (por arquivo e timestamp), typecheck/build registrados, tabelas reais do SQLite e presen?a booleana das vari?veis de integra??o. Mudan?a de arquivos ap?s a valida??o invalida evid?ncias antigas. Homologa??o permanece zero sem prova de produ??o; o escore operacional tem teto abaixo de 100% enquanto essa evid?ncia n?o existir.

Medi??o inicial real observada: **62% t?cnico, 23% operacional, 43% geral consolidado, 57% restante**. Sem medi??o anterior, tend?ncia ? ?sem medi??o anterior?. Estado por m?dulo (t?cnico / operacional / consolidado): RB Factory Sites 60/23/42; Social Media Factory 55/10/33; Auto Post Engine 55/10/33; Afiliados IA/Qwen 65/25/45; Mercado Livre 55/10/33; Dropshipping 65/25/45; Blog Factory IA 55/10/33; Factory Ebooks IA 55/10/33; TikTok 65/25/45; Checkout/PIX 65/25/45; Dashboard/autentica??o 75/50/63; Infraestrutura 75/50/63. Os valores mudam com novas execu??es e configura??o; o endpoint autenticado ? a fonte atual.

- Evid?ncias de testes registradas por `tools/jest-progress-reporter.cjs` em `.local-state/progress-evidence.json` (ignorado pelo Git, sem segredos). `npm run typecheck` e `npm run build` registram seus resultados via `tools/record-progress-check.ts` somente quando passam.
- Hist?rico SQLite: modelo `ProjectProgressSnapshot` e migration `20261220180000_project_progress_history` criados. Migration **n?o aplicada**. Portanto o c?lculo atual est? dispon?vel, mas hist?rico persistente e tend?ncia entre medi??es s? ativam ap?s backup e aplica??o autorizada.
- Dashboard: painel permanente responsivo com indicadores t?cnicos/operacionais, cart?es por m?dulo, pend?ncias e consulta de hist?rico; rotas protegidas pela chave administrativa j? existente.
- Atalho Desktop: `SALE-IA V2 - DASHBOARD CENTRAL.lnk`, chama `scripts/start-dashboard.ps1`, detecta `/api/health`, inicia com `npm run start` quando necess?rio e abre `http://127.0.0.1:3000/dashboard`. Atalho foi criado/verificado e o script foi executado; dashboard abriu no navegador. Usa `public/favicon.ico`.
- Valida??o local: 53 suites/245 testes Jest aprovados; typecheck, build e Prisma validate aprovados. `/api/health`, `/dashboard`, `/dashboard/auth/check` e `/dashboard/progress` retornaram HTTP 200. Redis local n?o estava ativo; filas em background ficaram indispon?veis. Nenhuma senha/chave foi exibida.

## Medi??o confirmada ap?s reporter corrigido ? 2026-12-22

A medi??o anterior anotada acima foi substitu?da. Ap?s a su?te Jest completa registrada corretamente (54 suites/248 testes), typecheck, build e Prisma validate finais, o endpoint autenticado calculou: **85% t?cnico, 41% operacional, 63% geral consolidado, 37% restante**. N?o existe medi??o persistida anterior; tend?ncia exibida como ?sem medi??o anterior?. Hist?rico SQLite continua pendente, pois sua migration ainda n?o foi aplicada.

M?dulo | T?cnico | Operacional | Geral
RB Factory Sites | 85% | 43% | 64%
Social Media Factory | 80% | 30% | 55%
Auto Post Engine | 80% | 30% | 55%
Afiliados IA / Qwen | 90% | 45% | 68%
Mercado Livre | 80% | 30% | 55%
Dropshipping | 65% | 25% | 45%
Blog Factory IA | 80% | 30% | 55%
Factory Ebooks IA | 80% | 30% | 55%
TikTok | 90% | 45% | 68%
Checkout e PIX | 90% | 45% | 68%
Dashboard e autentica??o | 100% | 70% | 85%
Infraestrutura compartilhada | 100% | 70% | 85%

A nota operacional n?o pode alcan?ar 100% sem homologa??o real. Valores de integra??o indicam somente presen?a de configura??o no ambiente, n?o credencial v?lida nem conectividade confirmada.

### Como o painel pontua

- T?cnico: implementa??o identificada (25 pontos), testes correspondentes aprovados e recentes (25), typecheck+build aprovados e posteriores ? altera??o (20), tabelas de persist?ncia encontradas no SQLite (10), baseline de autentica??o configurado e testes de seguran?a aprovados (10), vari?veis de integra??o presentes (at? 10). Apenas presen?a da vari?vel, sem validar valor/conectividade.
- Operacional: health local (10), tabela do m?dulo no banco (15), testes correspondentes aprovados e atuais (20), configura??o presente proporcionalmente (at? 25), homologa??o ponta a ponta comprovada (30, atualmente n?o pontuada). Cada m?dulo geral ? a m?dia t?cnica/operacional; cada indicador global ? a m?dia simples dos m?dulos.
- Os status s?o atualizados ao consultar o painel. Jest, typecheck e build registram evid?ncias; timestamps mais antigos que os arquivos/testes correspondentes s?o descartados.

Corre??o final da navega??o: o menu tamb?m aponta para os cart?es de estado de Factory Ebooks, TikTok, Checkout/PIX e Infraestrutura, que n?o t?m interface pr?pria identificada no diret?rio `public`. A navega??o n?o simula uma interface operacional. Nova valida??o ap?s essa mudan?a: 54 suites/249 testes aprovados; `/api/health` e `/dashboard/progress` responderam 200; medi??o permaneceu 85/41/63.

### Ajuste final de evid?ncia de testes e estado SQLite ? 2026-12-23

- O reporter mant?m o ?ltimo status e timestamp por arquivo de teste; uma execu??o parcial n?o apaga resultados de suites que n?o executou. Um m?dulo s? recebe os 25 pontos de teste se todos os arquivos de teste mapeados tiverem sucesso recente, posterior ?s altera??es relevantes. Reporter e scorer passaram em 54 suites/250 testes; os 2 testes focados de c?lculo/rotas passaram novamente (7 testes) ap?s mapear tabelas de opera??o.
- O scorer verifica as tabelas do banco. A central registrou `SalesAction` e `DropshipSupplier` ausentes no SQLite, bloqueando a persist?ncia completa de Dashboard/autentica??o. `REDIS_URL` tamb?m foi inclu?da como requisito de configura??o da infraestrutura; Redis local retornou ECONNREFUSED e filas em background ficaram desativadas.
- Medi??o final ap?s as corre??es: **84% t?cnico, 39% operacional, 62% geral, 38% restante**. Valores por m?dulo (t?cnico/operacional/geral): RB Factory 85/43/64; Social 80/30/55; Auto Post 80/30/55; Afiliados 90/45/68; Mercado Livre 80/30/55; Dropshipping 65/25/45; Blog 80/30/55; Ebooks 80/30/55; TikTok 90/45/68; Checkout/PIX 90/45/68; Dashboard 90/55/73; Infraestrutura 95/58/77.
- Continua pendente aplicar migrations ap?s backup/autoriza??o para habilitar hist?rico de progresso e atualizar tabelas ausentes. Nenhuma migration foi aplicada.




Social Media Factory / Auto Post update (2026-12-23): implementation in progress. Shared provider manager, brand/product schema and CRUD, brand schedule draft generation and provider provenance were added. Additive migration remains unapplied. Redis, OAuth credentials, per-network homologation and confirmed real publishing remain pending.
