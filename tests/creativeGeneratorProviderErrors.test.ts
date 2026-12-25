const mockGenerateWithMetadata = jest.fn();
const mockGetAvailableProviders = jest.fn();

jest.mock('../src/services/ai/aiProviderManager', () => ({
  aiProviderManager: {
    generateWithMetadata: (...args: any[]) => mockGenerateWithMetadata(...args),
    getAvailableProviders: () => mockGetAvailableProviders(),
  },
}));

import { generateCreative } from '../src/modules/social-media-factory/creative-generator';

const brand: any = {
  id: 'brand-1',
  name: 'Test Brand',
  description: null,
  targetAudience: null,
  serviceRegion: null,
  communicationTone: 'neutro',
  facts: '[]',
  verifiedClaims: '[]',
};

describe('social creative provider diagnostics', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reports missing provider configuration separately', async () => {
    mockGetAvailableProviders.mockReturnValue([{ name: 'gemini', available: false }]);
    await expect(generateCreative({ brand, platform: 'INSTAGRAM', angle: 'intro' }))
      .rejects.toThrow('AI_PROVIDER_NOT_CONFIGURED');
    expect(mockGenerateWithMetadata).not.toHaveBeenCalled();
  });

  it('reports provider request failure when keys exist but generation fails', async () => {
    mockGetAvailableProviders.mockReturnValue([{ name: 'gemini', available: true, enabled: true }]);
    mockGenerateWithMetadata.mockResolvedValue(null);
    await expect(generateCreative({ brand, platform: 'INSTAGRAM', angle: 'intro' }))
      .rejects.toThrow('AI_PROVIDER_GENERATION_FAILED');
  });
});
