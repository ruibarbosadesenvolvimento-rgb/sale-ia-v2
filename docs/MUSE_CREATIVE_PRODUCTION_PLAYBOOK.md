# Playbook de produção criativa — Muse + SALE-IA-V2

## Objetivo e limite da integração

Este playbook padroniza a produção de vídeos, imagens, eBooks, livros de colorir, planners e livros com o Muse e o recebimento no SALE-IA-V2.

**Fluxo atualmente suportado:** criar/exportar os arquivos no Muse (ou ferramenta autorizada) → abrir `/creative-production` → autenticar com a chave administrativa → enviar um lote → conferir os arquivos e o manifesto → revisar fora do fluxo de publicação.

A integração existente é um handoff de arquivos. Ela **não** chama uma API do Muse, não controla uma sessão do Muse Code, não publica em redes sociais ou marketplaces e não confirma direitos de uso. Não presumir API oficial do Muse até existir documentação, credenciais e teste de integração verificáveis.

Todos os lotes entram como `REVIEW_REQUIRED` e `NOT_PUBLISHED`. Não contornar essa barreira manualmente no banco.

## Regras gerais de produção

1. Produzir conteúdo original ou com direitos/licenças documentados.
2. Não copiar personagens, marcas, obras, layouts ou anúncios de terceiros.
3. Para produtos físicos, usar fotos e especificações reais fornecidas. Não inventar embalagem, dimensões, materiais, cores, certificações, resultados ou funcionalidades.
4. Não inserir depoimentos, avaliações, números de vendas, descontos, garantias ou alegações sem comprovação.
5. Conferir português brasileiro, ortografia, legibilidade, consistência visual e informações comerciais.
6. Manter arquivos-fonte editáveis quando o formato permitir, além do arquivo final.
7. Exportar nomes de arquivos claros, sem dados pessoais ou segredos.
8. Guardar a referência do briefing, origem dos ativos, licenças e responsável pela revisão no registro operacional do projeto.

## Padrões por tipo de entrega

### Vídeo comercial (VIDEO)

- Entrega principal vertical 9:16, 1080 × 1920, MP4 H.264; gerar versão 1:1 ou 16:9 somente quando o canal exigir.
- Incluir gancho inicial, demonstração verdadeira, benefício verificável e chamada para ação sem promessas enganosas.
- Legendas em português brasileiro, contraste suficiente e texto dentro das áreas seguras.
- Conferir áudio, cortes, ortografia, direitos de trilha e ausência de marcas/elementos não autorizados.
- Exportar também uma versão sem trilha licenciada quando necessário.

Briefing-base:
> Crie um vídeo comercial original para [produto/serviço], destinado a [público] no Brasil. Objetivo: [objetivo]. Use somente os fatos, imagens e especificações fornecidos: [fatos confirmados]. Formato vertical 9:16, 1080 × 1920, MP4, com legenda em português brasileiro, gancho claro, demonstração fiel e CTA [CTA]. Não invente preço, desconto, certificação, depoimento, desempenho ou característica. Não use marcas, personagens, músicas ou imagens de terceiros sem licença. Entregue roteiro, vídeo final e texto da publicação.

### Conjunto de imagens comerciais (IMAGE_SET)

- Pacote recomendado: 8 imagens; PNG ou JPEG, alta resolução, composição consistente.
- Cobrir: imagem principal, ângulos/detalhes, escala/contexto real, benefícios comprovados, dimensões/especificações e uma imagem de uso.
- Não alterar a aparência do produto nem criar acessórios que não acompanham o item.
- Se não houver foto de referência suficiente, solicitar imagens ao responsável em vez de simular detalhes.

Briefing-base:
> Gere um conjunto de 8 imagens originais para [produto]. A referência visual oficial é [arquivos/fotos]. Preserve fielmente formato, cor, material, marca e componentes visíveis. Não adicione acessórios ou certificações. Faça uma imagem principal limpa e sete imagens complementares com detalhes e informações confirmadas: [lista]. Textos em português brasileiro, revisão ortográfica e alta legibilidade. Entregue PNG/JPEG individualizados e uma lista dos conteúdos de cada imagem.

### eBook (EBOOK)

- Entregar PDF final e fonte editável (DOCX ou Markdown); capa separada quando possível.
- Incluir título, subtítulo, público, sumário, capítulos, conclusão, referências e aviso/disclaimer quando o tema exigir.
- Não fabricar referências, citações, dados ou credenciais de autores.
- Revisar links, sumário, paginação, fontes, imagens e direitos de reprodução.

Briefing-base:
> Desenvolva um eBook original sobre [tema] para [público brasileiro], com objetivo [objetivo]. Use linguagem [tom], estrutura com capa, apresentação, sumário, capítulos progressivos, exemplos originais, conclusão e referências verificáveis. Não invente fontes, pesquisas, estatísticas ou citações. Marque claramente pontos que dependem de validação. Entregue arquivo-fonte editável e PDF revisado, com metadados de título, autor autorizado, idioma e versão.

### Livro de colorir (COLORING_BOOK)

- Páginas individuais em PNG e PDF A4, preferencialmente 300 dpi.
- Desenhos originais em preto e branco, linhas limpas, áreas fechadas para colorir e margens adequadas.
- Uma ilustração por página; sem marcas, personagens protegidos ou texto decorativo ilegível.
- Conferir se nenhuma linha importante foi cortada na impressão.

Briefing-base:
> Crie um livro de colorir original com [número] páginas para [faixa etária/público], tema [tema]. Cada página deve ter uma única ilustração em preto e branco, contornos limpos, áreas amplas para colorir, fundo branco e margem de impressão A4. Não imite personagens, marcas ou estilos identificáveis protegidos. Não inclua sombras cinzentas excessivas. Entregue cada página como PNG individual e um PDF A4 consolidado, com capa e página de créditos.

### Planner (PLANNER)

- Entregar PDF pronto para impressão e fonte editável (DOCX/XLSX quando aplicável).
- Definir claramente período, idioma, formato, calendário, campos de preenchimento e feriados considerados.
- Não assumir feriados locais ou calendários anuais sem indicar a referência e o ano.
- Conferir datas, semanas, margens, páginas e campos imprimíveis.

Briefing-base:
> Crie um planner [diário/semanal/mensal/anual] para [público], período [datas/ano], em português brasileiro. Incluir [seções]. Deixar campos realmente utilizáveis para escrita, hierarquia visual clara e margens adequadas para impressão. Conferir todas as datas e dias da semana para o período informado. Não inventar feriados: listar a fonte ou deixar a seção configurável. Entregue PDF pronto para impressão e fonte editável.

### Livro (BOOK)

- Entregar manuscrito editável e PDF de leitura; EPUB somente após validação de conversão.
- Definir público, gênero, estrutura, autoria e direitos de imagens/fontes.
- Revisar continuidade, capítulos, sumário, numeração, créditos e metadados.
- Não imitar a voz de autor vivo nem reutilizar texto protegido.

Briefing-base:
> Escreva uma obra original do gênero [gênero] para [público], com premissa [premissa], tom [tom] e extensão aproximada [extensão]. Crie personagens e acontecimentos originais. Não copie obras, personagens, cenas ou a voz identificável de autores vivos. Entregue manuscrito editável, sinopse, sumário, créditos e PDF revisado. Identifique claramente quaisquer elementos que dependam de revisão humana.

## Checklist de revisão antes de aprovar

- [ ] O título, tipo de produto e descrição correspondem ao conteúdo real.
- [ ] Todos os arquivos abrem e estão completos; o download autenticado funciona.
- [ ] Arquivos e formatos correspondem ao padrão solicitado.
- [ ] Ortografia, gramática, legibilidade e consistência foram revisadas.
- [ ] Fatos, preços, medidas, benefícios e alegações foram conferidos com fontes do responsável.
- [ ] Direitos autorais, licenças, fontes, trilhas e imagens foram verificados.
- [ ] Não há dados pessoais, credenciais, metadados indevidos ou conteúdo oculto.
- [ ] A versão final foi aprovada por pessoa responsável e a evidência foi registrada.
- [ ] A publicação permanece desativada até integração oficial, autorização por canal e aprovação explícita.

## Limites técnicos atuais do intake

- Autenticação administrativa e limite de 20 requisições por minuto.
- Até 10 arquivos por lote; 25 MiB por arquivo; 250 MiB por lote.
- Tipos/extensões permitidos são definidos na rota; assinatura é conferida para formatos binários.
- ZIP é armazenado sem extração.
- O manifesto registra nome original, nome interno aleatório, MIME, tamanho e SHA-256.
- O armazenamento usa `CREATIVE_PRODUCTION_DIR` ou `storage/creative-production` por padrão.

**Atenção para hospedagem:** antes do deploy, configurar um volume persistente e backups para `CREATIVE_PRODUCTION_DIR`. Filesystem efêmero/serverless pode perder arquivos em reinicializações ou novas instâncias. Não considerar produção pronta sem teste de persistência, restauração e limite de armazenamento.

## Próxima integração necessária

A próxima etapa de engenharia é adicionar um catálogo de ativos e ações auditáveis de revisão (aprovar/rejeitar com responsável, data e motivo), preservando o padrão fail-closed. Depois disso, preparar fichas de anúncio exportáveis por canal. A publicação só deve ser implementada por adapters oficiais, com OAuth, escopos, homologação e consentimento específico.
