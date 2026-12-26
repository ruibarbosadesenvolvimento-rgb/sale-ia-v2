/**
 * The public Braip help center documents product discovery and affiliation
 * through the authenticated Loja UI, plus postback/webhook configuration.
 * It does not document the catalog REST endpoint previously guessed here.
 *
 * Do not call an invented endpoint or import unverified prices/commissions.
 * Affiliate sales can still be received through the separately configured
 * Braip postback integration; catalog import stays disabled until Braip
 * supplies an official API contract for affiliate product discovery.
 */
export class BraipAPI {
  async buscarProdutosCampeoes(): Promise<[]> {
    console.info('[Braip] Importacao automatica do catalogo desativada: endpoint oficial de produtos afiliados nao documentado.');
    return [];
  }
}
