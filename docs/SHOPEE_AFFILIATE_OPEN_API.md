# Shopee Affiliate Open API — SALE-IA-V2

Este adaptador é para o **programa de afiliados Shopee Brasil**. Ele é separado da Shopee Seller Open Platform usada para administrar uma loja.

## Configuração

No painel do programa de afiliados, solicite acesso à Open API e configure no servidor:

- `SHOPEE_AFFILIATE_APP_ID`
- `SHOPEE_AFFILIATE_SECRET`

Não coloque o Secret no navegador, no repositório ou em mensagens. O adaptador assina a requisição GraphQL no backend usando SHA-256 e o corpo JSON exato enviado.

Endpoint usado: `https://open-api.affiliate.shopee.com.br/graphql`.

## Rotas administrativas

Todas as rotas usam `adminAuthorization`.

- `GET /api/affiliate-networks/shopee/status` — verifica apenas se as duas variáveis existem; não confirma autorização efetiva na Shopee.
- `POST /api/affiliate-networks/shopee/search` — pesquisa ofertas sem gravar no banco.
- `POST /api/affiliate-networks/shopee/import` — importa/atualiza as ofertas válidas na tabela `AffiliateOffer`.

Exemplo de corpo:

```json
{
  "keyword": "organizador de cozinha",
  "page": 1,
  "limit": 20,
  "sortType": 1
}
```

O limite por chamada é 50 itens. A resposta informa `hasNextPage`; páginas seguintes devem ser solicitadas explicitamente.

## Integridade dos dados

- Só são importadas ofertas com ID, nome, preço mínimo positivo, comissão válida e link de afiliado HTTPS.
- Preço, vendas, avaliação e comissão são observações retornadas pela API; não são previsão nem garantia de conversão.
- A taxa retornada como fração (por exemplo, `0.0850`) é normalizada para pontos percentuais (8,5%).
- Campos ausentes permanecem nulos; o adaptador não inventa preço, vendas, nota, comissão ou estoque.
- O link de afiliado fornecido pela Shopee é preservado; não se cria um link substituto.
- Credenciais ausentes, assinatura inválida, limite e indisponibilidade retornam códigos de erro explícitos.

## O que este adaptador não faz

- Não é uma integração Shopee Seller Center.
- Não publica anúncios, não atualiza estoque, não cria pedidos e não compra produtos de fornecedores.
- Não confirma comissão paga; os valores de comissão da oferta são estimativas até a validação do programa.
- Não substitui a autorização/permissões concedidas pela Shopee ao App ID.
