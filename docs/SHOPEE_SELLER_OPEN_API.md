# Shopee Seller Open API — OAuth, leitura e diagnóstico

A integração Seller é independente da Shopee Affiliate Open API. A autorização OAuth e os tokens são armazenados criptografados no registro `AffiliateNetwork` usando AES-256-GCM e `AFFILIATE_CREDENTIALS_KEY`.

## Configuração

Configure no backend:

- `SHOPEE_PARTNER_ID`
- `SHOPEE_PARTNER_KEY`
- `SHOPEE_SELLER_REDIRECT_URI` — URL pública exata cadastrada no app Shopee, terminando em `/api/mercadolivre/dropshipping/shopee-seller/oauth/callback`.
- `AFFILIATE_CREDENTIALS_KEY` — chave hexadecimal de 64 caracteres (32 bytes). Gere e guarde em um gerenciador de segredos; não a envie pelo chat nem a versione.

O fluxo exige que o app Shopee tenha as permissões correspondentes e que o callback HTTPS esteja cadastrado no console.

## Fluxo OAuth

1. Com autenticação administrativa, chame `POST /api/mercadolivre/dropshipping/shopee-seller/oauth/start`.
2. Abra o campo `authorizationUrl` retornado e autorize a loja na Shopee.
3. A Shopee redireciona para o callback cadastrado com `code`, `shop_id` e o `state` preservado.
4. O backend troca o código por access/refresh tokens e os salva criptografados. O código OAuth é de uso único e expira em 10 minutos; o state é de uso único e expira em 5 minutos.
5. As consultas de loja e itens renovam o access token quando necessário e persistem o novo refresh token rotacionado.

A Shopee informa validade de 4 horas para access token e 30 dias para refresh token. O refresh token é de uso único; a resposta de renovação deve substituir imediatamente os dois tokens persistidos. Se o refresh token expirar ou for revogado, será necessária nova autorização da loja.

## Rotas administrativas (sob `/api/mercadolivre`)

- `POST /dropshipping/shopee-seller/oauth/start` — inicia autorização; exige admin.
- `GET /dropshipping/shopee-seller/oauth/callback` — callback público, validado por state de uso único e TTL.
- `GET /dropshipping/shopee-seller/status` — estado da conexão e expiração dos tokens, sem expor segredos.
- `GET /dropshipping/shopee-seller/shop` — consulta a loja autorizada.
- `POST /dropshipping/shopee-seller/items` — consulta até 50 IDs da própria loja; body: `{"itemIds":[123,456]}`.

## Limites

- Somente leitura: `shop.get_shop_info` e `product.get_item_base_info`.
- Não pesquisa catálogo público de outras lojas.
- Não cria/atualiza anúncios, não sincroniza estoque/pedidos, não compra de fornecedores e não publica automaticamente.
- A renovação usa lock distribuído no banco (`SystemConfig`), com lease de 25 segundos, espera limitada e liberação por proprietário; isso coordena instâncias que compartilham o mesmo banco. Se a espera expirar, a API retorna `SHOPEE_SELLER_REFRESH_BUSY` e a operação pode ser repetida após alguns segundos.
- A validade da autorização concedida pelo seller é independente da validade dos tokens e pode exigir reconexão após o prazo escolhido no consentimento.

Consulte a documentação oficial atual da Shopee Open Platform e confirme as permissões do app antes de habilitar novas operações.
