import { prisma } from '../../mercadoLivre/lib/prisma';
import { KiwifyAPI } from '../integrations/kiwify.api';
import { BraipAPI } from '../integrations/braip.api';
import { ClickbankAPI } from '../integrations/clickbank.api';

const kiwifyAPI = new KiwifyAPI();
const braipAPI = new BraipAPI();
const clickbankAPI = new ClickbankAPI();

function validAffiliateProduct(product: any): boolean {
  if (!product || typeof product !== 'object') return false;
  const id = String(product.produtoIdExterno || '').trim();
  const name = String(product.nome || '').trim();
  const platform = String(product.plataforma || '').trim();
  const link = String(product.linkAfiliado || '').trim();
  const price = Number(product.preco);
  const commission = Number(product.comissaoPercentual);
  if (!id || !name || !platform || !Number.isFinite(price) || price <= 0) return false;
  if (!Number.isFinite(commission) || commission <= 0 || commission > 100) return false;
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export class HunterService {
  async executarBusca(_nichos: string[]) {
    console.log('[Hunter Analista] Iniciando busca em redes de afiliados...');
    const providers = [
      { name: 'kiwify', search: () => kiwifyAPI.buscarProdutosAfiliados() },
      { name: 'braip', search: () => braipAPI.buscarProdutosCampeoes() },
      { name: 'clickbank', search: () => clickbankAPI.buscarProdutosCampeoesInternacionais() },
    ];

    const settled = await Promise.allSettled(providers.map(provider => provider.search()));
    const todosProdutos: any[] = [];
    settled.forEach((result, index) => {
      if (result.status === 'fulfilled' && Array.isArray(result.value)) {
        todosProdutos.push(...result.value);
      } else if (result.status === 'rejected') {
        console.warn('[Hunter Analista] Provedor indisponível:', providers[index].name);
      }
    });

    const produtosSalvos: any[] = [];
    const seen = new Set<string>();
    for (const prod of todosProdutos) {
      if (!validAffiliateProduct(prod)) continue;
      const platform = String(prod.plataforma).trim().toLowerCase();
      const externalId = String(prod.produtoIdExterno).trim();
      const key = platform + ':' + externalId;
      if (seen.has(key)) continue;
      seen.add(key);

      const jaExiste = await prisma.afiliadoProduto.findFirst({
        where: { produtoIdExterno: externalId, plataforma: platform },
      });
      if (jaExiste) continue;

      const salvo = await prisma.afiliadoProduto.create({
        data: {
          plataforma: platform,
          produtoIdExterno: externalId,
          nome: String(prod.nome).trim(),
          categoria: prod.categoria || null,
          tipo: String(prod.tipo || 'digital'),
          preco: Number(prod.preco),
          comissaoPercentual: Number(prod.comissaoPercentual),
          linkAfiliado: String(prod.linkAfiliado).trim(),
          thumbnail: prod.thumbnail || null,
          temperatura: Number.isFinite(Number(prod.temperatura)) ? Number(prod.temperatura) : null,
          score: Number.isFinite(Number(prod.score)) ? Number(prod.score) : 0,
          status: String(prod.status || 'ativo'),
        },
      });
      produtosSalvos.push(salvo);
    }

    console.log('[Hunter Analista] Produtos válidos novos:', produtosSalvos.length);
    return produtosSalvos;
  }
}

export const hunterService = new HunterService();
