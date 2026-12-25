# Hunter Prospector

O endpoint `POST /api/hunter/research` suporta três modos:

## 1. Encontrar clientes para criação ou melhoria de sites

```json
{
  "mode": "WEBSITE_CLIENTS",
  "segment": "clínicas odontológicas",
  "region": "Poços de Caldas, MG",
  "city": "Poços de Caldas",
  "state": "MG",
  "maxResults": 50
}
```

A pesquisa usa os provedores de prospecção empresarial configurados no RB Factory, salva os resultados no cadastro de prospects, evita duplicatas e identifica empresas sem site ou com oportunidade de melhoria. A qualificação final depende dos dados e auditorias disponíveis.

## 2. Encontrar empresas por segmento e região

```json
{
  "mode": "SEGMENT_CLIENTS",
  "segment": "distribuidoras de embalagens",
  "region": "Espírito Santo",
  "maxResults": 50
}
```

Retorna empresas encontradas no segmento e região informados, aproveitando o mesmo pipeline de enriquecimento e deduplicação.

## 3. Pesquisar oportunidades de mercado

```json
{
  "mode": "MARKET_OPPORTUNITY",
  "market": "serviços B2B",
  "region": "Brasil",
  "objective": "identificar oportunidades que possam ser testadas com baixo capital"
}
```

Usa Gemini com Google Search. Requer `GEMINI_API_KEY`. O resultado é salvo como oportunidade e as evidências retornadas são registradas separadamente.

## Regras operacionais

- `segment` (ou `niche`) é obrigatório nos dois modos de prospecção.
- `region` ou `city` é obrigatório nos dois modos de prospecção.
- `maxResults` é limitado a 1–100.
- A rota continua protegida pelo middleware administrativo já existente.
- Os resultados dependem dos provedores e credenciais configurados; não são garantidos quando um provedor estiver indisponível.
- Não enviar mensagens comerciais automaticamente: a prospecção apenas identifica e registra empresas.
