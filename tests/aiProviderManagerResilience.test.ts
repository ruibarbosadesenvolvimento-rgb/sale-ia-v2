import { AIProvider, AIProviderName } from '../src/services/ai/aiProvider';
import { AIProviderManager } from '../src/services/ai/aiProviderManager';

function makeProvider(name: AIProviderName, generate: jest.Mock): AIProvider {
  return { name, isAvailable: () => true, modelName: () => name + '-model', generate };
}

describe('AI provider manager resilience', () => {
  const oldOrder = process.env.AI_PROVIDER_ORDER;
  const oldFallback = process.env.AI_PROVIDER_FALLBACK_ENABLED;
  const oldRetries = process.env.AI_PROVIDER_RETRIES;

  afterEach(() => {
    if (oldOrder === undefined) delete process.env.AI_PROVIDER_ORDER; else process.env.AI_PROVIDER_ORDER = oldOrder;
    if (oldFallback === undefined) delete process.env.AI_PROVIDER_FALLBACK_ENABLED; else process.env.AI_PROVIDER_FALLBACK_ENABLED = oldFallback;
    if (oldRetries === undefined) delete process.env.AI_PROVIDER_RETRIES; else process.env.AI_PROVIDER_RETRIES = oldRetries;
  });

  it('continues to the configured fallback when a provider throws', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.AI_PROVIDER_FALLBACK_ENABLED = 'true';
    process.env.AI_PROVIDER_RETRIES = '0';
    const manager: any = new AIProviderManager();
    const primary = jest.fn().mockRejectedValue(new Error('network failure'));
    const fallback = jest.fn().mockResolvedValue('valid response');
    manager.providers = [makeProvider('gemini', primary), makeProvider('groq', fallback)];

    await expect(manager.generateWithMetadata({ prompt: 'test' })).resolves.toMatchObject({
      text: 'valid response', provider: 'groq', fallback: true,
    });
    expect(primary).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledTimes(1);
  });
});
