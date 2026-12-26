import axios from 'axios';

export class ClickbankAPI {
  private developerKey = process.env.CLICKBANK_DEV_KEY || '';
  private affiliateKey = process.env.CLICKBANK_AFFILIATE_KEY || '';
  private affiliateNickname = process.env.CLICKBANK_AFFILIATE_NICKNAME || '';

  async buscarProdutosCampeoesInternacionais() {
    if (!this.developerKey || !this.affiliateKey || !this.affiliateNickname) {
      console.info('[Clickbank] Credenciais/apelido não configurados; importação ignorada.');
      return [];
    }

    try {
      const response = await axios.get('https://api.clickbank.com/rest/1.3/marketplace/search', {
        headers: {
          Authorization: 'Basic ' + Buffer.from(this.developerKey + ':' + this.affiliateKey).toString('base64'),
          Accept: 'application/json',
        },
        params: { category: 'Health & Fitness', maxResults: 20, sortBy: 'popularity' },
        timeout: 15000,
      });

      const data = Array.isArray(response.data) ? response.data
        : Array.isArray(response.data?.products) ? response.data.products : [];
      const products = [];

      for (const item of data) {
        const commission = Number(item?.commissionPercentage);
        const price = Number(item?.price);
        const currency = String(item?.currency || '').toUpperCase();
        const vendor = String(item?.vendor || '').trim().toLowerCase();
        const productName = String(item?.name || item?.title || item?.productName || '').trim();
        const popularity = Number(item?.popularityRank);

        // Never turn a missing rank, price, name or commission into a made-up value.
        if (!productName || !/^[a-z0-9-]{2,80}$/.test(vendor) ||
            !Number.isFinite(price) || price <= 0 || currency !== 'BRL' ||
            !Number.isFinite(commission) || commission < 50 || commission > 100 ||
            !Number.isFinite(popularity) || popularity <= 0) continue;

        const link = new URL('https://' + this.affiliateNickname.toLowerCase() + '.' + vendor + '.hop.clickbank.net');
        products.push({
          plataforma: 'clickbank',
          produtoIdExterno: vendor,
          nome: productName.slice(0, 200),
          categoria: String(item?.category || 'Health & Fitness').slice(0, 100),
          tipo: 'digital',
          preco: price,
          comissaoPercentual: commission,
          linkAfiliado: link.toString(),
          thumbnail: typeof item?.thumbnail === 'string' ? item.thumbnail : '',
          temperatura: popularity,
          score: this.calcularScore(commission, popularity),
          status: 'ativo',
          motivoCampeao: 'Comissão observada de ' + commission + '%; preço observado em BRL; ranking de popularidade: ' + popularity + '.',
        });
      }

      console.info('[Clickbank] Ofertas completas e verificáveis:', products.length);
      return products;
    } catch (error: any) {
      const status = Number(error?.response?.status || 0);
      console.warn('[Clickbank] Consulta ao catálogo falhou:', status || 'NETWORK_ERROR');
      return [];
    }
  }

  private calcularScore(comissao: number, popularidade: number): number {
    const popularidadeScore = Math.max(0, Math.min(10, 10 - (popularidade / 10)));
    return Math.round((comissao * 0.5 + popularidadeScore * 0.3 + 2) * 100) / 100;
  }
}
