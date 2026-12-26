# Shopee Seller Open API — leitura e diagnóstico

Este adaptador é separado da Shopee Affiliate Open API.

## Credenciais

Configure no backend:

- `SHOPEE_PARTNER_ID`
- `SHOPEE_PARTNER_KEY`
- `SHOPEE_SHOP_ID`
- `SHOPEE_ACCESS_TOKEN`

A assinatura V2 usa HMAC-SHA256 sobre a concatenação `partner_id + api_path + timestamp + access_token + shop_id`, usando Partner Key como segredo. O timestamp é Unix em segundos.

**Atenção:** o access token da Shopee tem validade curta (documentação indica 4 horas). Esta primeira entrega não implementa OAuth, renovação/rotação do refresh token nem armazenamento seguro persistente desses tokens. Para teste, é necessário fornecer um access token válido; não considerar a integração pronta para operação contínua.

## Rotas administrativas (sob `/api/mercadolivre`)

- `GET /dropshipping/shopee-seller/status` — mostra se as variáveis existem e as capacidades disponíveis.
- `GET /dropshipping/shopee-seller/shop` — consulta informações da loja autorizada.
- `POST /dropshipping/shopee-seller/items` — consulta dados base de até 50 itens da própria loja; corpo: `{"itemIds":[123,456]}`.

Todas as rotas estão atrás do guard administrativo já aplicado ao router Mercado Livre.

## Limites desta entrega

- Somente leitura: `shop.get_shop_info` e `product.get_item_base_info`.
- Não pesquisa o catálogo público de outras lojas.
- Não cria nem atualiza anúncios, não sincroniza estoque ou pedidos, não compra de fornecedores e não publica automaticamente.
- Permissões dependem da categoria e aprovação do App no Shopee Open Platform.
- Respostas da API incluem request ID para diagnóstico; segredos e tokens nunca são devolvidos ao cliente.

Consulte a documentação oficial atual da Shopee Open Platform antes de habilitar novos endpoints e permissões.
