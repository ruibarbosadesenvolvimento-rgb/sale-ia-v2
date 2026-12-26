import axios from 'axios';

type KiwifyProduct = {
  id?: string | number;
  name?: string;
  price?: number | string;
  commission_percentage?: number | string;
  affiliate_link?: string;
  image_url?: string;
  temperature?: number | string;
};

function finiteNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function extractProducts(payload: unknown): KiwifyProduct[] {
  if (Array.isArray(payload)) return payload as KiwifyProduct[];
  if (!payload || typeof payload !== 'object') return [];
  const value = (payload as { data?: unknown }).data;
  if (Array.isArray(value)) return value as KiwifyProduct[];
  if (value && typeof value === 'object' && Array.isArray((value as { data?: unknown }).data)) {
    return (value as { data: KiwifyProduct[] }).data;
  }
  return [];
}

export class KiwifyAPI {
  private readonly baseURL = 'https://api.kiwify.com.br/v1';
  private readonly token = process.env.KIWIFY_ACCESS_TOKEN || '';

  getAccessToken(): string {
    return this.token;
  }

  async buscarProdutosAfiliados() {
    if (!this.token) {
      console.warn('[Kiwify] KIWIFY_ACCESS_TOKEN não configurado; busca não executada.');
      return [];
    }

    try {
      const response = await axios.get(this.baseURL + '/affiliates/products', {
        headers: {
          Authorization: 'Bearer ' + this.token,
          'Content-Type': 'application/json'
        },
        params: { status: 'active', limit: 50 },
        timeout: 15000
      });

      const produtos = [];
      for (const item of extractProducts(response.data)) {
        if (!item || typeof item !== 'object') continue;

        // IDs externos precisam vir do provedor; nunca fabricar um identificador com Date.now().
        const produtoIdExterno = item.id === undefined || item.id === null ? '' : String(item.id).trim();
        if (!produtoIdExterno) continue;

        const nome = typeof item.name === 'string' ? item.name.trim().slice(0, 200) : '';
        if (!nome) continue;

        const comissaoPercentual = finiteNumber(item.commission_percentage, -1);
        const preco = finiteNumber(item.price, -1);
        const temperatura = Math.max(0, Math.min(100, finiteNumber(item.temperature, 50)));
        if (comissaoPercentual < 30 || comissaoPercentual > 100 || preco < 20) continue;

        let categoria = 'outros';
        const nomeLower = nome.toLowerCase();
        if (nomeLower.includes('emagrec') || nomeLower.includes('saude') || nomeLower.includes('capsula') || nomeLower.includes('pele')) {
          categoria = 'saude';
        } else if (nomeLower.includes('renda') || nomeLower.includes('marketing') || nomeLower.includes('curso') || nomeLower.includes('trafego')) {
          categoria = 'tecnologia';
        } else if (nomeLower.includes('relacionamento') || nomeLower.includes('casal')) {
          categoria = 'relacionamento';
        }

        produtos.push({
          plataforma: 'kiwify',
          produtoIdExterno,
          nome,
          categoria,
          tipo: 'digital',
          preco,
          comissaoPercentual,
          linkAfiliado: typeof item.affiliate_link === 'string' ? item.affiliate_link.trim() : '',
          thumbnail: typeof item.image_url === 'string' ? item.image_url.trim() : '',
          temperatura,
          score: this.calcularScore(preco, comissaoPercentual, temperatura),
          status: 'ativo'
        });
      }
      return produtos;
    } catch (error: any) {
      console.error('[Kiwify] Falha ao consultar API:', {
        status: error?.response?.status || null,
        code: typeof error?.code === 'string' ? error.code : 'KIWIFY_API_ERROR'
      });
      return [];
    }
  }

  private calcularScore(preco: number, comissao: number, temperatura: number): number {
    const ticketIdeal = preco >= 47 && preco <= 197 ? 10 : 5;
    return (comissao * 0.5) + ((temperatura / 10) * 0.3) + (ticketIdeal * 0.2);
  }
}
