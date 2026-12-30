# Integração Muse + SALE-IA-V2

Atualizado em 2026-12-29. Este documento diferencia o Muse pessoal (aplicativo Windows), Muse Code e Meta Model API. Uma sessão autenticada no aplicativo Muse não concede automaticamente credenciais de API ao SALE-IA-V2.

## 1. Capacidades oficiais do Muse pessoal

O aplicativo Muse pode:
- Conversar por texto e voz, manter contexto entre chats e executar tarefas em várias etapas.
- Pesquisar e navegar na web com navegador controlado pelo usuário e pelo agente.
- Preencher formulários online, clicar, digitar, reservar serviços e acompanhar preços.
- Usar credenciais no Secure Credentials Store sem expor senhas ao modelo.
- Conectar serviços por Connectors autorizados; disponibilidade depende da conta, região e lista exibida no app.
- Ler, resumir, editar e criar documentos, PDFs, planilhas, imagens e podcasts.
- Criar imagens e vídeos; Muse Image 2 e Muse Video 2 permitem edição iterativa, referências e vídeo com áudio sincronizado.
- Criar pesquisas, dashboards, documentos, podcasts e tarefas agendadas por Skills.
- Definir lembretes, acompanhar metas e monitorar assuntos em segundo plano.
- Trabalhar com arquivos e aplicativos no desktop com permissões concedidas pelo sistema.
- Solicitar aprovação antes de ações importantes, como enviar mensagens, compartilhar dados ou comprar; o usuário pode interromper ou assumir o navegador.

A lista concreta de Connectors deve ser conferida em Muse > Settings > Connectors. Não assumir que existe conector de vendedor para Mercado Livre, Shopee ou TikTok Shop só porque o Muse navega na web.

## 2. Muse Code não é o Muse pessoal

O comando `irm https://dev.meta.ai/install.ps1 | iex` instala Muse Code, o agente de programação para terminal/CI. Ele planeja, edita arquivos e executa comandos no repositório com sandbox e aprovações. Não é a sessão desktop do Muse pessoal nem uma credencial de navegador/marketplace.

## 3. Superfícies oficiais para integração de software

Meta Model API usa `https://api.meta.ai/v1` e uma chave de API própria (`MODEL_API_KEY`), separada do login do aplicativo Muse.

Modelos e superfícies publicados pela Meta:
- Muse Spark / Muse Wonder / Muse Ember: raciocínio, planejamento, tarefas e tool/function calling.
- Muse Image 2: geração e edição de imagens; endpoints de images generations/edits.
- Muse Video 2: geração de vídeo com áudio; jobs em `/v1/videos`, polling e download.
- Muse Voice Transcribe: transcrição de áudio.
- Muse Realtime Voice: conversação de voz em tempo real.
- SAM 3.1: segmentação de objetos em imagens e vídeos.
- Responses API: fluxos agentic com estado, web search, tool search e code interpreter conforme disponibilidade da API.
- Computer use: agente que opera um desktop por screenshots; exige que o próprio produto hospede e controle o ambiente de computador. Não é automaticamente a mesma sessão de navegador do app Muse.

No tool calling, o modelo apenas solicita a chamada. O SALE-IA-V2 deve validar argumentos, executar uma função allowlisted, registrar a ação e devolver o resultado. Nunca executar comandos arbitrários enviados pelo modelo.

## 4. O que já está integrado ao SALE-IA-V2

- `/creative-production`: painel para importar arquivos exportados pelo Muse.
- `POST /api/creative-production/intake`: recebe lotes autenticados de até 10 arquivos, 25 MiB por arquivo e 250 MiB por lote.
- Validação de extensão, MIME e assinatura; armazenamento privado fora de `public/`; nomes internos aleatórios e hash SHA-256.
- Tipos: VIDEO, IMAGE_SET, EBOOK, COLORING_BOOK, PLANNER, BOOK e OTHER.
- Catálogo pesquisável, filtros por tipo/status e revisão com revisor, justificativa e data.
- Download autenticado dos arquivos.
- Todos os lotes começam em `REVIEW_REQUIRED`; mesmo aprovados continuam com `publicationStatus=NOT_PUBLISHED`.
- Playbook de briefing e checklist editorial em `docs/MUSE_CREATIVE_PRODUCTION_PLAYBOOK.md`.

O SALE-IA-V2 agora também possui um provedor de texto opcional Meta Muse Model API no gerenciador central de IA. Ele usa `META_MODEL_API_KEY`, `META_MODEL_API_BASE_URL` e `META_MODEL_MODEL`, com padrão `muse-spark-1.3`; o provedor fica indisponível até a chave própria ser configurada e pode operar como principal ou fallback conforme `AI_PROVIDER_ORDER`. Isso integra geração textual pelo Model API, mas não habilita por si só geração de imagem/vídeo, navegador ou formulários.

A integração do app pessoal continua sendo handoff seguro de arquivos. Não existe vínculo automático entre o login do Muse no Windows e o SALE-IA-V2.

## 5. Fluxos a absorver

### Produção criativa
1. Criar briefing por marca/produto/campanha.
2. Produzir no Muse e exportar arquivos.
3. Importar pelo painel ou endpoint autenticado.
4. Validar assinatura, tamanho, formato, hash e metadados.
5. Revisar conteúdo, direitos, alegações comerciais, qualidade e correspondência com o produto real.
6. Aprovar ou rejeitar; manter histórico e justificativa.
7. Gerar ficha de anúncio por canal, sem publicar até haver API oficial, credenciais e aprovação específica.

### Formulários e operações web
1. O agente prepara dados a partir do cadastro do produto/empresa.
2. O formulário é preenchido somente em ambiente autorizado, com credenciais protegidas por secret store ou OAuth oficial.
3. Antes de enviar, comprar, publicar, alterar preço/estoque, contratar ou compartilhar dados, exibir resumo e exigir aprovação humana explícita.
4. Guardar trilha de auditoria: operador, domínio, formulário/campo, dados propostos, aprovação, resultado e timestamp.
5. Não armazenar senhas em prompts, logs, manifestos ou banco em texto puro.
6. Preferir API oficial do marketplace; usar automação visual apenas onde termos, permissões e estabilidade permitirem.

## 6. Próxima camada técnica necessária

- Serviço Meta Model API com `MODEL_API_KEY` no secret manager do ambiente (nunca no Git).
- Cliente HTTP com timeout, retries limitados, controle de custo e allowlist de modelos.
- Agente de ferramentas com funções tipadas: consultar produtos/estoque, preparar ficha de anúncio, listar lotes criativos, baixar ativo, preparar rascunho de formulário e consultar status de integração.
- Fila de tarefas: `PENDING -> RUNNING -> AWAITING_APPROVAL -> COMPLETED/FAILED/CANCELLED`.
- Tela de aprovações e log imutável das ações.
- Para computer use: VM/browser isolado, screenshots, política de domínios permitidos, botão de parar e handoff humano.
- Conectores oficiais por marketplace (OAuth, escopos mínimos, refresh token seguro, sandbox/homologação e limites de API).
- Adaptadores de Muse Image, Muse Video e transcrição caso o usuário escolha a API paga da Meta para geração dentro do SALE-IA-V2.

## 7. Limites de ativação

Não ativar ações externas enquanto não existirem hospedagem definitiva, armazenamento persistente, domínio HTTPS, chaves/credenciais oficiais, políticas de permissões, homologação e aprovação do usuário. Não simular publicação ou preenchimento de formulários. Não usar scraping ou automação de navegador para contornar APIs, autenticação, CAPTCHA ou termos de serviço.

## 8. Fontes oficiais

- https://ai.meta.com/muse/
- https://about.fb.com/br/news/2026/12/coloque-o-trabalho-em-dia-e-faca-seu-negocio-crescer-com-o-muse-para-pmes/
- https://www.meta.com/help/superintelligence/2124746764949121/
- https://www.meta.com/help/superintelligence/2797651547267109/
- https://www.meta.com/help/superintelligence/1687253048996149/
- https://dev.meta.ai/docs/overview
- https://dev.meta.ai/docs/tool-calling
- https://dev.meta.ai/docs/cookbook/tool-function-calling


## 9. Muse Image 2 e Muse Video 2 integrados por API

A partir desta revisão, o SALE-IA-V2 expõe endpoints administrativos protegidos em `/api/muse-media`:
- `GET /status`: configuração, modelos e estimativas de custo.
- `POST /images/generate`: gera 1 a 4 imagens com `muse-image-2.0`, guarda os arquivos em lote privado `IMAGE_SET` e cria revisão `REVIEW_REQUIRED`.
- `POST /videos`: cria job assíncrono com `muse-video-2.0`.
- `GET /videos/:videoId`: consulta status do job.
- `GET /videos/:videoId/content`: baixa o MP4 quando o job estiver concluído.

Configuração:
- `META_MODEL_API_KEY`: chave Bearer própria da Meta Model API.
- `META_MODEL_API_BASE_URL=https://api.meta.ai/v1`.
- `MUSE_MEDIA_GENERATION_ENABLED=false`: permanece desligado por padrão. Ativar somente depois de configurar orçamento e consentimento.
- Cada solicitação exige `confirmSpend: true` e `maxCostUsd` igual ou superior à estimativa. Estimativas atuais documentadas: US$ 0,01 por imagem e US$ 0,08 por segundo de vídeo; confirmar preços vigentes antes de produção.

Exemplo de geração de imagem (a chamada só é aceita com confirmação explícita de custo):
```json
{
  "title": "Poços Brindes - campanha",
  "prompt": "Foto comercial fiel à caneca de porcelana de referência...",
  "n": 2,
  "size": "1024x1024",
  "output_format": "webp",
  "confirmSpend": true,
  "maxCostUsd": 0.02
}
```

Exemplo de criação de vídeo de 8 segundos:
```json
{
  "title": "Poços Brindes - vídeo vertical",
  "prompt": "Apresentação comercial do produto de referência...",
  "duration": 8,
  "ratio": "9:16",
  "confirmSpend": true,
  "maxCostUsd": 0.64
}
```

As imagens geradas são armazenadas privadamente para revisão. Vídeos permanecem como jobs na Meta até serem baixados pelo endpoint autenticado e importados ao catálogo. Nenhum endpoint publica em rede social ou marketplace. As rotas exigem autenticação administrativa e rate limit.
