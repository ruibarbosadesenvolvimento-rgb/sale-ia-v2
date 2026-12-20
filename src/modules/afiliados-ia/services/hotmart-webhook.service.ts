import { prisma } from '../../mercadoLivre/lib/prisma';

export class HotmartWebhookService {
  async processarEvento(evento: any) {
    const eventoNome = String(evento?.event || evento?.eventName || '').trim().toUpperCase();
    const dados = evento?.data && typeof evento.data === 'object' ? evento.data : evento;
    if (!['PURCHASE_APPROVED', 'PURCHASE_REFUNDED'].includes(eventoNome)) {
      return { recebido: true, evento: eventoNome || 'UNKNOWN', ignorado: true };
    }

    const transacao = dados?.transaction && typeof dados.transaction === 'object' ? dados.transaction : dados;
    const hotmartId = String(transacao?.hid || transacao?.transaction_id || '').trim().slice(0, 200);
    if (!hotmartId) throw new Error('HOTMART_TRANSACTION_ID_REQUIRED');
    const externalEventKey = 'hotmart:' + hotmartId;

    if (eventoNome === 'PURCHASE_APPROVED') {
      const produto = transacao?.product && typeof transacao.product === 'object' ? transacao.product : {};
      const valorVenda = Number(transacao?.price?.value ?? 0);
      const comissao = Number(transacao?.commission?.value ?? 0);
      if (!Number.isFinite(valorVenda) || valorVenda < 0 || !Number.isFinite(comissao) || comissao < 0) {
        throw new Error('HOTMART_AMOUNT_INVALID');
      }
      const produtoIdExterno = String(produto.id || '').trim().slice(0, 160);
      const produtoNome = String(produto.name || '').trim().slice(0, 200);

      try {
        const result = await prisma.$transaction(async tx => {
          const existing = await tx.afiliadoPublicacao.findUnique({ where: { externalEventKey } });
          const legacyExisting = existing || await tx.afiliadoPublicacao.findFirst({
            where: { canal: 'hotmart_webhook', postIdExterno: hotmartId },
          });
          if (legacyExisting) {
            return { duplicate: true, sale: legacyExisting, commission: legacyExisting.comissaoGerada || 0 };
          }

          let produtoAfiliado = produtoIdExterno
            ? await tx.afiliadoProduto.findFirst({ where: { plataforma: 'hotmart', produtoIdExterno } })
            : null;
          if (!produtoAfiliado && produtoNome) {
            produtoAfiliado = await tx.afiliadoProduto.findFirst({ where: { plataforma: 'hotmart', nome: produtoNome } });
          }
          if (!produtoAfiliado) {
            produtoAfiliado = await tx.afiliadoProduto.create({
              data: {
                plataforma: 'hotmart',
                produtoIdExterno: produtoIdExterno || 'hotmart_' + hotmartId,
                nome: produtoNome || 'Produto Hotmart',
                categoria: 'outros',
                tipo: 'digital',
                preco: valorVenda,
                comissaoPercentual: 0,
                linkAfiliado: '',
                score: 0,
                status: 'ativo',
              },
            });
          }

          const sale = await tx.afiliadoPublicacao.create({
            data: {
              produtoId: produtoAfiliado.id,
              canal: 'hotmart_webhook',
              postIdExterno: hotmartId,
              externalEventKey,
              dataPublicacao: new Date(),
              vendasConfirmadas: 1,
              comissaoGerada: comissao,
              status: 'venda_confirmada',
            },
          });
          await tx.afiliadoProduto.update({
            where: { id: produtoAfiliado.id },
            data: {
              vendasConfirmadas: { increment: 1 },
              comissaoTotal: { increment: comissao },
            },
          });
          return { duplicate: false, sale, commission: comissao };
        });
        return {
          recebido: true,
          evento: eventoNome,
          vendaId: result.sale.id,
          comissao: result.commission,
          ...(result.duplicate ? { duplicado: true } : {}),
        };
      } catch (error: any) {
        if (error?.code === 'P2002') {
          const duplicate = await prisma.afiliadoPublicacao.findUnique({ where: { externalEventKey } });
          if (duplicate) return { recebido: true, evento: eventoNome, vendaId: duplicate.id, comissao: duplicate.comissaoGerada || 0, duplicado: true };
        }
        throw error;
      }
    }

    return prisma.$transaction(async tx => {
      const sale = await tx.afiliadoPublicacao.findFirst({
        where: { canal: 'hotmart_webhook', postIdExterno: hotmartId },
      });
      if (!sale) return { recebido: true, evento: eventoNome, reembolso: hotmartId, vendaEncontrada: false };
      const changed = await tx.afiliadoPublicacao.updateMany({
        where: { id: sale.id, status: { not: 'reembolso' } },
        data: { status: 'reembolso', vendasConfirmadas: 0, comissaoGerada: 0 },
      });
      if (!changed.count) return { recebido: true, evento: eventoNome, reembolso: hotmartId, duplicado: true };

      const produto = await tx.afiliadoProduto.findUnique({ where: { id: sale.produtoId } });
      if (produto) {
        const comissaoAnterior = Number(sale.comissaoGerada || 0);
        const vendasAnteriores = Number(sale.vendasConfirmadas || 0);
        await tx.afiliadoProduto.update({
          where: { id: produto.id },
          data: {
            vendasConfirmadas: { decrement: Math.min(vendasAnteriores, Number(produto.vendasConfirmadas || 0)) },
            comissaoTotal: { decrement: Math.min(comissaoAnterior, Number(produto.comissaoTotal || 0)) },
          },
        });
      }
      return { recebido: true, evento: eventoNome, reembolso: hotmartId };
    });
  }
}