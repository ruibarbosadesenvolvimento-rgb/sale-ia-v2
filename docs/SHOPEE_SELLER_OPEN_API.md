# Shopee Seller Open API — autenticação e leitura

Este adaptador é separado da Shopee Affiliate Open API.

## Configuração inicial

Configure no backend:

- `SHOPEE_PARTNER_ID`
- `SHOPEE_PARTNER_KEY`
- `AFFILIATE_CREDENTIALS_KEY` — 64 caracteres hexadecimais (32 bytes), usada pelo serviço de credenciais criptografadas.

Obtenha a autorização da loja na Shopee Open Platform e troque o authorization code pelo primeiro par de tokens conforme o fluxo oficial. O Sale-IA-V2 recebe esse primeiro par uma única vez pela rota administrativa abaixo. Não envie tokens em logs, tickets ou no frontend.

### Gravar o primeiro par de tokens

`POST /api/mercadolivre/dropshipping/shopee-seller/tokens`

Cabeçalho administrativo já exigido pelo router: `x-mercado-livre-admin-key`.

Corpo:

```json
{
  "shopId": 123456,
  "accessToken": "<token inicial>",
  "refreshToken": "<refresh token inicial>"
}
```

A resposta contém somente o shop ID e a validade estimada do access token. Os tokens são armazenados usando AES-256-GCM pelo serviço compartilhado de credenciais; não são devolvidos ao cliente.

## Renovação automática

Antes de uma chamada Seller, o serviço verifica a validade do access token. Quando restam cinco minutos ou menos, chama `POST /api/v2/auth/access_token/get`, assina a requisição pública com HMAC-SHA256 e grava o novo `access_token` e o novo `refresh_token` criptografados.

A Shopee define access token de aproximadamente quatro horas e refresh token de 30 dias, de uso único. Cada renovação substitui os dois valores; o refresh token antigo não deve ser reutilizado. A renovação concorrente é serializada dentro de uma instância do processo. Em implantação com múltiplas réplicas, é necessário um lock distribuído/coordenação compartilhada antes de escalar horizontalmente.

## Rotas administrativas (sob `/api/mercadolivre`)

- `GET /dropshipping/shopee-seller/status` — informa se as credenciais e o parceiro estão configurados, sem expor tokens.
- `POST /dropshipping/shopee-seller/tokens` — grava o primeiro par de tokens.
- `GET /dropshipping/shopee-seller/shop` — consulta informações da loja autorizada; renova tokens se necessário.
- `POST /dropshipping/shopee-seller/items` — consulta dados base de até 50 itens da própria loja; corpo: `{"itemIds":[123,456]}`; renova tokens se necessário.

Todas as rotas estão atrás do guard administrativo já aplicado ao router Mercado Livre e a configuração de tokens tem limite adicional de requisições.

## Limites desta entrega

- Somente leitura: `shop.get_shop_info` e `product.get_item_base_info`.
- Não pesquisa o catálogo público de outras lojas.
- Não cria nem atualiza anúncios, não sincroniza estoque ou pedidos, não compra de fornecedores e não publica automaticamente.
- Permissões dependem da categoria e aprovação do App no Shopee Open Platform.
- A primeira autorização/código OAuth ainda é obtida fora deste módulo; o endpoint recebe o par inicial já emitido pela Shopee.
- O refresh token é de uso único. Se a renovação falhar após a Shopee consumi-lo e antes de persistir a resposta, será necessária reautorização da loja.
- Respostas da API incluem request ID para diagnóstico; segredos e tokens nunca são devolvidos ao cliente.
