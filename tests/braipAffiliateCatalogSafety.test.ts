import { BraipAPI } from '../src/modules/afiliados-ia/integrations/braip.api';

describe('Braip catalog adapter safety', () => {
  it('does not call an undocumented catalog endpoint or invent products', async () => {
    const products = await new BraipAPI().buscarProdutosCampeoes();
    expect(products).toEqual([]);
  });
});
