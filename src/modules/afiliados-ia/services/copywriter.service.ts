import { prisma } from '../../mercadoLivre/lib/prisma';

const MAX_COPY_BATCH_SIZE = 10;

const OPENERS = [
  (name: string) => `Conheça ${name}.`,
  (name: string) => `Veja os detalhes de ${name}.`,
  (name: string) => `Uma opção para você conhecer: ${name}.`,
  (name: string) => `Confira as informações sobre ${name}.`,
  (name: string) => `Quer saber mais sobre ${name}? Veja a página do produto.`,
  (name: string) => `Avalie se ${name} atende ao que você procura.`,
  (name: string) => `Consulte as informações disponíveis sobre ${name}.`,
  (name: string) => `Veja a apresentação de ${name} na página do produto.`,
  (name: string) => `Confira ${name} e conheça os detalhes informados pelo vendedor.`,
  (name: string) => `Acesse a página de ${name} para consultar as condições atuais.`,
];

function safeProductName(value: unknown): string {
  return String(value || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 180);
}

export class CopywriterService {
  async gerarCopies(produtoId: string, quantidade: number = 3) {
    if (typeof produtoId !== 'string' || !produtoId.trim()) {
      throw new Error('Produto invalido');
    }
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > MAX_COPY_BATCH_SIZE) {
      throw new Error('Quantidade de copies deve ser um inteiro entre 1 e 10');
    }

    const produto = await prisma.afiliadoProduto.findUnique({ where: { id: produtoId.trim() } });
    if (!produto) throw new Error('Produto nao encontrado');

    const name = safeProductName(produto.nome);
    if (!name) throw new Error('Nome do produto invalido');
    const productUrl = typeof produto.linkAfiliado === 'string' ? produto.linkAfiliado.trim() : '';
    const details = 'Consulte a pagina do produto para verificar descricao, preco e condicoes atuais.';
    const copies = [];

    for (let i = 0; i < quantidade; i++) {
      const opener = OPENERS[i % OPENERS.length](name);
      const texto = [
        opener,
        details,
        productUrl ? `Saiba mais: ${productUrl}` : 'Consulte o canal oficial do vendedor para mais informacoes.',
      ].join('\n\n');

      const copy = await prisma.afiliadoCopy.create({
        data: {
          produtoId: produto.id,
          tipo: 'reel',
          conteudo: texto,
          canal: 'instagram',
        },
      });
      copies.push(copy);
    }

    console.log('[Copywriter] ' + copies.length + ' copies geradas para: ' + name + ' (categoria: ' + produto.categoria + ')');
    return copies;
  }
}
