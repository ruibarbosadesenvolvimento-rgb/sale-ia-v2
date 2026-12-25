# Social Auto Post Engine — operação

## Componentes

- API: cadastro de marcas/produtos, criação de rascunhos, aprovação, consulta de fila, métricas e reconciliação manual.
- Scheduler: verifica agendas por marca, enfileira somente jobs aprovados/elegíveis e reconcilia jobs PROCESSING antigos.
- Worker: consome a fila BullMQ e executa a publicação na conta explicitamente vinculada ao job.
- Redis: transporte da fila. A persistência do estado do job continua no banco via Prisma.

## Configuração do processo worker

Configure no ambiente do servidor (nunca em arquivos versionados):

- `SOCIAL_POSTING_ENGINE_ENABLED=true`
- `SOCIAL_POSTING_WORKER_ENABLED=true`
- `SOCIAL_POSTING_SCHEDULER_ENABLED=true`
- `REDIS_URL` apontando para Redis acessível pelo servidor
- `SOCIAL_MEDIA_TOKEN_ENCRYPTION_KEY` para proteger tokens OAuth
- credenciais OAuth e variáveis específicas de cada plataforma
- chave de provedor IA para geração de rascunhos

Inicie o processo dedicado com `npm run worker:social-posting`. Mantenha-o supervisionado por um gerenciador de processos e configure reinício automático após falha. A API e o worker devem usar o mesmo banco e a mesma instância lógica de Redis.

## Ciclo seguro de publicação

1. Criar rascunho associado à marca, produto opcional e conta de destino.
2. Revisar texto, mídia, alegações e horário.
3. Aprovar explicitamente o job.
4. Scheduler enfileira quando a data agendada e o próximo retry forem elegíveis.
5. Worker publica usando a conta vinculada ao job.
6. Consultar histórico/logs e registrar métricas observadas na plataforma.

A aprovação é obrigatória. Não habilite publicação em produção sem validar OAuth, permissões, URLs HTTPS públicas de mídia, limites de API e consentimentos exigidos pela rede.

## Estados e recuperação

- `DRAFT`: conteúdo ainda não aprovado.
- `APPROVED`: aprovado e aguardando horário/fila.
- `PROCESSING`: tentativa em execução ou aguardando confirmação assíncrona do provedor.
- `PUBLISHED`: provedor confirmou publicação.
- `TRANSIENT`: falha recuperável; nova tentativa só após `nextAttemptAt`.
- `PERMANENT`: falha que exige correção antes de nova publicação.
- `UNKNOWN_DELIVERY`: resultado externo inconclusivo; reenvio automático bloqueado.

Jobs `PROCESSING` sem atualização por mais de dez minutos passam por reconciliação. Se o provedor não oferecer consulta confiável, o job vai para `UNKNOWN_DELIVERY`, sem reenvio automático. O operador deve verificar a publicação diretamente no canal oficial e usar a ação de reconciliação manual, informando evidência. Só autorize nova tentativa depois de confirmar que o provedor não publicou.

## Métricas e histórico

O histórico de logs é exibido na fila. Métricas como impressões, curtidas, comentários, compartilhamentos, salvamentos, cliques e conversões devem ser registradas com valor não negativo e fonte identificada. São dados informados pelo operador, não métricas coletadas automaticamente.

## Limites de homologação

CI verde comprova validação automatizada de código, não publicação real. Antes de declarar uma rede operacional, testar em conta de homologação e confirmar o post no canal externo, URL/ID retornados, consulta de status, expiração/renovação OAuth e tratamento de falhas. LinkedIn e WhatsApp permanecem identificados como integrações necessárias no registry atual.
