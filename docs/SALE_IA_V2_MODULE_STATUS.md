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
