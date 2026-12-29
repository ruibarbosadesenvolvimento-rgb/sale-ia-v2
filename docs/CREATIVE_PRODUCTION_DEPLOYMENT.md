# Deploy da Fábrica Criativa

A Fábrica Criativa guarda arquivos e manifestos no filesystem configurado por `CREATIVE_PRODUCTION_DIR` (padrão `storage/creative-production`). Em produção, configure essa variável para um diretório privado em volume persistente, fora de `public/` e fora de diretórios temporários.

## Configuração

```env
CREATIVE_PRODUCTION_DIR=/var/lib/sale-ia/creative-production
```

O caminho acima é apenas um exemplo: use o caminho de volume persistente fornecido pela hospedagem. Garanta permissão de leitura/escrita para o usuário do processo, espaço disponível, backup e teste de restauração.

## Checklist antes de receber arquivos comerciais

- [ ] Diretório fora da raiz pública e sem exposição por servidor estático.
- [ ] Volume persistente anexado a todas as instâncias que atendem as rotas.
- [ ] Permissões mínimas de leitura/escrita para o processo.
- [ ] Backup periódico e teste de restauração de lote e manifesto.
- [ ] Monitoramento de espaço e política de retenção aprovada.
- [ ] `SALE_IA_ADMIN_KEY` configurada como secret, nunca no repositório.
- [ ] HTTPS habilitado no painel e nas rotas de API.
- [ ] Teste de upload, listagem, revisão e download após reinicialização/deploy.

## Limitações atuais

O intake armazena arquivos no filesystem local persistente. Ainda não há adapter de object storage (S3/R2/Blob), antivírus, CDN privada ou API direta do Muse. ZIP é guardado sem extração. Todos os lotes começam em `REVIEW_REQUIRED` e `NOT_PUBLISHED`. A aprovação editorial não publica conteúdo.
