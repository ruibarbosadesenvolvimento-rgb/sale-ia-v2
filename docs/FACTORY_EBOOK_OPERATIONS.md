# Factory eBooks — operação e homologação

## O que está implementado

- Pesquisa de nichos e sugestões editoriais com indicação explícita quando dados são referências locais não verificadas.
- Geração de imagens por Gemini, com validação de MIME type, tamanho e diretório de saída.
- Geração de PDF de miolo em formatos 8.5x11, 6x9 e 8x10.
- Validação de caminhos de imagens e capas, impedindo leitura fora dos diretórios permitidos.
- Geração de metadados, descrição, palavras-chave e categorias sugeridas para Amazon KDP.
- Calendário social de 30 dias e importação dos itens como rascunhos na Social Media Factory.
- Listagem e download autenticado de PDFs gerados.

## Configuração

- `SALE_IA_ADMIN_KEY`: chave usada pelo middleware administrativo das rotas.
- `GEMINI_API_KEY`: necessária para gerar imagens com Gemini.
- Banco de dados e migrations Prisma aplicadas para a integração com Social Media Factory.
- Diretório `output/factory-ebook` precisa ser gravável pelo processo do backend; imagens ficam em `imagens` e capas fornecidas em `capas`.

## Pré-verificação

Consulte `GET /status` (com autenticação administrativa) para verificar banco de dados, permissão de escrita, configuração Gemini e capacidades disponíveis. O endpoint nunca retorna segredos. `directKdpUpload: false` indica que o módulo prepara metadados, mas não publica diretamente na Amazon.

## Fluxo

1. Analisar nicho e revisar sugestões, lembrando que tendências locais não são dados atuais de vendas.
2. Definir título, tema, autor, formato e número de páginas.
3. Gerar o livro completo com `POST /livro/gerar-completo` (prefixo da API configurado pelo servidor). Esse fluxo gera as imagens que faltam e falha explicitamente se o provedor não gerar alguma imagem.
4. Conferir metadados e status do PDF. `READY_FOR_REVIEW` exige imagens de todas as páginas e um arquivo de capa separado validado. `REVIEW_REQUIRED` indica que ainda há itens incompletos.
5. Baixar o PDF pela rota de download e inspecionar visualmente todas as páginas.
6. Preparar os metadados KDP pela rota `/amazon/preparar-upload`, revisar manualmente e adaptar aos requisitos atuais da loja/território.
7. Gerar calendário social, importar os 30 conteúdos como DRAFT e revisar antes de qualquer agendamento/publicação.

Todas as rotas do módulo usam o middleware `adminAuthorization`.

## Imagens Muse aprovadas no PDF do eBook

A Factory eBooks pode montar um PDF usando imagens geradas pela API Muse Image 2, desde que os arquivos tenham sido importados na Fábrica Criativa e aprovados por um revisor.

1. Gere as imagens na página /creative-production com a API Muse habilitada, confirmação individual de custo e formato PNG.
2. No catálogo da Fábrica Criativa, revise o lote IMAGE_SET e aprove somente imagens adequadas ao livro.
3. Copie o ID do lote e os IDs dos arquivos aprovados exibidos no catálogo.
4. Na página /factory-ebook, informe o ID do lote, título, tema e um ID de imagem por linha, na ordem das páginas.
5. O endpoint POST /api/factory-ebook/livro/gerar-com-imagens-muse exige que o lote esteja APPROVED, seja IMAGE_SET, e que todos os arquivos selecionados estejam aprovados, tenham assinatura/MIME PNG ou JPEG válidos e mantenham o SHA-256 original.
6. O módulo copia os arquivos validados para o armazenamento privado de imagens do eBook e gera o PDF. O manifesto do PDF registra o lote e os IDs de origem para rastreabilidade.
7. Baixe e revise todas as páginas antes de considerar o material pronto para KDP.

Esta etapa não gera imagens novas, não cria custos adicionais na API Muse e não publica na Amazon. A geração original continua sujeita à chave Meta, ao feature flag MUSE_MEDIA_GENERATION_ENABLED=true e à confirmação de custo por solicitação.

## Cálculo de dimensões da capa completa KDP

A rota autenticada POST /amazon/capa/calcular-dimensoes calcula as dimensões de uma capa paperback contínua (contracapa + lombada + frente), com sangria de 0,125 polegada. Entrada JSON: trimSize (6x9, 8x10 ou 8.5x11), pageCount (24–828) e paperType (BW_WHITE, BW_CREAM ou COLOR). A resposta inclui largura/altura em polegadas e milímetros, largura da lombada e se o texto da lombada é permitido (80 páginas ou mais).

Multiplicadores usados: branco 0,002252 pol/página; creme 0,0025 pol/página; colorido 0,002347 pol/página. A rota é apenas uma calculadora de especificação: não cria a arte nem o PDF final. Antes do upload, confirmar a configuração exata no Cover Calculator oficial da KDP, pois a disponibilidade de formato/papel varia por marketplace e opção de impressão.

## Limites que não podem ser confundidos com entrega concluída

- O módulo gera PDF de miolo; não calcula automaticamente a lombada nem gera um arquivo de capa completa pronto para impressão KDP.
- `preparar-upload` prepara metadados. Não envia livros para a Amazon KDP.
- Não há confirmação de publicação, aprovação editorial ou venda na Amazon.
- Palavras-chave e categorias são sugestões; revisar no painel KDP.
- A criação de imagens consome quota/créditos do Gemini.
- Um PDF com status `REVIEW_REQUIRED` não deve ser enviado como livro final.
- A importação do calendário social cria rascunhos, não publicações.

## Homologação

- [ ] Gemini gera imagem PNG/JPEG e salva em diretório esperado.
- [ ] Formato MIME não suportado é rejeitado.
- [ ] PDF é gerado nos três tamanhos aceitos.
- [ ] Cada imagem e capa usada está dentro dos diretórios permitidos.
- [ ] Download rejeita nomes e caminhos inválidos.
- [ ] Metadados não inventam vendas, rankings, faixa etária ou atributos não fornecidos.
- [ ] Livro completo só é considerado pronto para revisão quando todas as imagens e capa separada estão validadas.
- [ ] Calendário importa 30 rascunhos e bloqueia importação repetida.
- [ ] Upload/publicação KDP permanece manual até existir integração oficial documentada e credenciais aprovadas.
