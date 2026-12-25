# Mercado Livre — OAuth, Webhooks e Sincronização

## Variáveis obrigatórias em produção

Configure no ambiente do servidor (nunca no navegador ou no Git):

- `MERCADO_LIVRE_APP_ID`: ID numérico da aplicação no painel de desenvolvedores. Obrigatório em produção; sem ele o callback responde `503 WEBHOOK_NOT_CONFIGURED`.
- `MERCADO_LIVRE_CLIENT_ID` e `MERCADO_LIVRE_CLIENT_SECRET`: credenciais OAuth da aplicação.
- `MERCADO_LIVRE_REDIRECT_URI`: URL HTTPS exata cadastrada no painel, terminando em `/api/mercadolivre/auth/callback`.
- `MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY`: chave de criptografia conforme formato/entropia descritos no guia de credenciais.
- `MERCADO_LIVRE_ADMIN_KEY` ou `SALE_IA_ADMIN_KEY`: chave administrativa forte para operações de gestão.

A conta vendedora precisa concluir o OAuth e permanecer ativa. O `user_id` recebido no evento é usado para resolver a conta autorizada; o worker não escolhe uma conta ativa arbitrariamente.

## Callback e tópicos implementados

Cadastre no painel Mercado Livre a URL pública HTTPS:

```text
https://SEU-DOMINIO/api/mercadolivre/webhooks
```

Tópicos atualmente processados:

| Tópico | Recurso | Ação |
|---|---|---|
| `items` | `/items/{id}` | Sincroniza o anúncio e valida a conta proprietária |
| `orders_v2` | `/orders/{id}` | Consulta o pedido pela API oficial, valida `seller.id` e atualiza o registro da conta |
| `shipments` | `/shipments/{id}` | Consulta o envio pela API oficial, usando `x-format-new: true`, e valida a conta proprietária |

O Mercado Livre envia `resource` como caminho relativo, por exemplo `/orders/123`. O callback normaliza o caminho para o host oficial, valida protocolo/host/porta/credenciais/traversal, persiste o evento antes do ACK e responde rapidamente. O processamento é assíncrono.

O worker inicia junto com o servidor, busca até 20 eventos por ciclo e usa intervalo padrão de 60 segundos (`MERCADO_LIVRE_WEBHOOK_WORKER_INTERVAL_MS` pode ajustar o intervalo, mínimo 5 segundos). Eventos transitórios permanecem pendentes para retry; recursos 404 são encerrados; tópicos ainda não implementados permanecem pendentes e são contabilizados nos logs.

### Recuperar notificações perdidas

Exemplo para pedidos:

```http
POST /api/mercadolivre/webhooks/recover
Content-Type: application/json
x-sale-ia-admin-key: SUA_CHAVE_ADMINISTRATIVA

{
  "accountId": "ID_INTERNO_DA_CONTA",
  "topic": "orders_v2",
  "offset": 0,
  "limit": 10
}
```

Exemplo para anúncios:

```json
{
  "accountId": "ID_INTERNO_DA_CONTA",
  "topic": "items",
  "siteId": "MLB",
  "offset": 0,
  "limit": 10
}
```

A operação não executa a sincronização no request administrativo; ela enfileira os eventos válidos para o worker. Consulte a resposta de contagens e os logs do worker antes de avançar o offset.

## Tópicos ainda não processados

Não habilite até existir handler e teste de regressão específico: `payments`, `messages`, `questions`, `claims`, `items_prices` e demais tópicos fora da lista acima. Não marque manualmente esses eventos como processados para ocultar pendências.

## Segurança operacional

- Use HTTPS obrigatório no callback.
- Mantenha a aplicação e o banco inacessíveis diretamente pela Internet; use WAF/Cloudflare Tunnel e política de acesso administrativa.
- Configure no WAF a restrição de origem conforme a lista oficial de IPs do Mercado Livre e mantenha-a atualizada. A lista pode mudar.
- `MERCADO_LIVRE_APP_ID` valida que o evento declara a aplicação esperada, mas não é uma assinatura criptográfica. O worker não confia no estado enviado pelo webhook: consulta o recurso diretamente pela API usando o token OAuth da conta.
- Não registre tokens, segredos, payloads completos ou dados pessoais nos logs.
- Monitore eventos pendentes e falhas do worker. Não faça reprocessamento manual em massa sem identificar a causa.
- Use o endpoint administrativo `POST /api/mercadolivre/webhooks/recover` para recuperar notificações perdidas. A operação exige `MERCADO_LIVRE_APP_ID`, conta ativa e chave administrativa; limite de 10 chamadas/minuto.
- O corpo aceita `accountId`, `topic`, `offset`, `limit`; para `items`, informe também `siteId` (por exemplo `MLB`). Tópicos aceitos: `items`, `orders_v2`, `shipments`.
- A recuperação filtra por `application_id` e `user_id` da conta selecionada, deduplica eventos já enfileirados e retorna contagens de recebidos/inseridos/duplicados/ignorados. O worker processa os novos eventos no ciclo normal.
- A documentação oficial informa até dois dias de histórico. Para o tópico `items`, a consulta também requer `site_id`.

## Testes antes de produção

1. Concluir OAuth com uma conta de teste autorizada.
2. Configurar `MERCADO_LIVRE_APP_ID` e URL HTTPS no painel.
3. Assinar somente os tópicos implementados.
4. Gerar alteração real de anúncio, pedido e envio na conta de teste.
5. Confirmar persistência do evento, sincronização na conta correta e ausência de duplicidade.
6. Confirmar que eventos com recurso inválido, conta divergente ou host externo não alteram dados.
7. Verificar recuperação de falhas e fila de tópicos não suportados.

## Referências oficiais

- [Notificações do Mercado Livre](https://developers.mercadolivre.com.br/produto-receba-notificacoes)
- [Segurança de aplicações e webhooks](https://developers.mercadolivre.com.br/pt_br/referencias-de-dominios-produtos-e-atributos-para-autopecas/seguranca-de-aplicacoes)
- [Quick Start — configuração de notificações e missed_feeds](https://developers.mercadolivre.com.br/devcenter/desenvolvimento-in-house)
