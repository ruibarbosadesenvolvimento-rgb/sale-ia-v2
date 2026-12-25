import { AIProvider, AIProviderName } from '../src/services/ai/aiProvider';
import { AIProviderManager } from '../src/services/ai/aiProviderManager';

const provider = (name: AIProviderName, text: string | null): AIProvider => ({
  name,
  isAvailable: () => true,
  modelName: () => `${name}-model`,
  generate: jest.fn().mockResolvedValue(text),
});

describe('AI provider manager policy', () => {
  const oldOrder = process.env.AI_PROVIDER_ORDER;
  const oldFallback = process.env.AI_PROVIDER_FALLBACK_ENABLED;
  const oldRetries = process.env.AI_PROVIDER_RETRIES;
  const oldQwenEnabled = process.env.QWEN_ENABLED;
  afterEach(() => {
    if (oldOrder === undefined) delete process.env.AI_PROVIDER_ORDER; else process.env.AI_PROVIDER_ORDER = oldOrder;
    if (oldFallback === undefined) delete process.env.AI_PROVIDER_FALLBACK_ENABLED; else process.env.AI_PROVIDER_FALLBACK_ENABLED = oldFallback;
    if (oldRetries === undefined) delete process.env.AI_PROVIDER_RETRIES; else process.env.AI_PROVIDER_RETRIES = oldRetries;
    if (oldQwenEnabled === undefined) delete process.env.QWEN_ENABLED; else process.env.QWEN_ENABLED = oldQwenEnabled;
  });

  it('reports disabled Qwen as unavailable in provider status', () => {
    process.env.QWEN_ENABLED = 'false';
    const manager: any = new AIProviderManager();
    manager.providers = [provider('qwen', 'unused'), provider('groq', 'ok')];
    expect(manager.getAvailableProviders().find((item: any) => item.name === 'qwen')).toMatchObject({ available: false, enabled: false });
  });

  it('does not call Qwen unless QWEN_ENABLED is explicitly true', async () => {
    process.env.AI_PROVIDER_ORDER = 'qwen,groq';
    process.env.QWEN_ENABLED = 'false';
    process.env.AI_PROVIDER_FALLBACK_ENABLED = 'true';
    const manager: any = new AIProviderManager();
    const qwen = provider('qwen', 'must-not-run');
    const groq = provider('groq', 'groq-ok');
    manager.providers = [qwen, groq];
    await expect(manager.generateWithMetadata({ prompt: 'x' })).resolves.toMatchObject({ provider: 'groq', text: 'groq-ok' });
    expect(qwen.generate).not.toHaveBeenCalled();
  });

  it('reports provider/model provenance when the primary provider succeeds', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.AI_PROVIDER_FALLBACK_ENABLED = 'true';
    const manager: any = new AIProviderManager();
    manager.providers = [provider('gemini', '{"ok":true}'), provider('groq', 'fallback')];
    await expect(manager.generateWithMetadata({ prompt: 'x', jsonMode: true })).resolves.toEqual({ text: '{"ok":true}', provider: 'gemini', model: 'gemini-model', fallback: false });
  });

  it('does not switch provider after a primary failure when fallback is disabled', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.AI_PROVIDER_FALLBACK_ENABLED = 'false';
    process.env.AI_PROVIDER_RETRIES = '0';
    const manager: any = new AIProviderManager();
    const primary = provider('gemini', null);
    const alternative = provider('groq', 'would-change-format');
    manager.providers = [primary, alternative];
    await expect(manager.generateWithMetadata({ prompt: 'x', jsonMode: true })).resolves.toBeNull();
    expect(primary.generate).toHaveBeenCalledTimes(1);
    expect(alternative.generate).not.toHaveBeenCalled();
  });

  it('retries the same provider only the configured bounded number of times', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.AI_PROVIDER_FALLBACK_ENABLED = 'false';
    process.env.AI_PROVIDER_RETRIES = '1';
    const manager: any = new AIProviderManager();
    const primary = provider('gemini', null);
    (primary.generate as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce('ok');
    manager.providers = [primary, provider('groq', 'unused')];
    await expect(manager.generateWithMetadata({ prompt: 'x' })).resolves.toMatchObject({ provider: 'gemini', fallback: false, text: 'ok' });
    expect(primary.generate).toHaveBeenCalledTimes(2);
  });

  it('reports an enabled fallback provider when explicitly allowed', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.AI_PROVIDER_FALLBACK_ENABLED = 'true';
    const manager: any = new AIProviderManager();
    manager.providers = [provider('gemini', null), provider('groq', '{"fallback":true}')];
    await expect(manager.generateWithMetadata({ prompt: 'x', jsonMode: true })).resolves.toEqual({ text: '{"fallback":true}', provider: 'groq', model: 'groq-model', fallback: true });
  });
});
