jest.mock('../src/services/contentFactory/contentGenerator.service', () => ({
  ContentGeneratorService: jest.fn().mockImplementation(() => ({
    generateContentForProduct: jest.fn().mockResolvedValue({ productId: 'afiliado-1' }),
  })),
}));
jest.mock('../src/services/contentFactory/affiliateContentGenerator.service', () => ({
  generateContentForAllActiveProducts: jest.fn(),
}));
jest.mock('../src/services/ai/aiProviderManager', () => ({
  aiProviderManager: { getAvailableProviders: jest.fn() },
}));

import { contentFactoryController } from '../src/controllers/contentFactory.controller';
import { generateContentForAllActiveProducts } from '../src/services/contentFactory/affiliateContentGenerator.service';
import { aiProviderManager } from '../src/services/ai/aiProviderManager';

describe('Content Factory controller', () => {
  const response = () => {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (aiProviderManager.getAvailableProviders as jest.Mock).mockReturnValue([{ name: 'gemini', available: true }]);
    (generateContentForAllActiveProducts as jest.Mock).mockResolvedValue([
      { productId: 'p1', success: true }, { productId: 'p2', success: false, error: 'AI_PROVIDER_GENERATION_FAILED' },
    ]);
  });

  it('generates content for a single valid product id', async () => {
    const res = response();
    await contentFactoryController.generateOne({ body: { productId: 'afiliado-1' } } as any, res);
    expect(res.json).toHaveBeenCalledWith({ sucesso: true, dados: { productId: 'afiliado-1' } });
  });

  it('rejects a missing product id', async () => {
    const res = response();
    await contentFactoryController.generateOne({ body: {} } as any, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('runs the batch generator instead of returning a placeholder message', async () => {
    const res = response();
    await contentFactoryController.generateLatest({} as any, res);
    expect(generateContentForAllActiveProducts).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      sucesso: false, parcial: true, total: 2, falhas: 1,
    }));
  });

  it('fails clearly when no AI provider is configured', async () => {
    (aiProviderManager.getAvailableProviders as jest.Mock).mockReturnValue([]);
    const res = response();
    await contentFactoryController.generateLatest({} as any, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(generateContentForAllActiveProducts).not.toHaveBeenCalled();
  });
});
