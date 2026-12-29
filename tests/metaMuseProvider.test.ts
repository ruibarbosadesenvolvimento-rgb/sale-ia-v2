import { MetaMuseProvider } from '../src/services/ai/providers/metaMuseProvider';

describe('Meta Muse Model API provider', () => {
  const oldKey = process.env.META_MODEL_API_KEY;
  const oldModel = process.env.META_MODEL_MODEL;
  afterEach(() => {
    if (oldKey === undefined) delete process.env.META_MODEL_API_KEY; else process.env.META_MODEL_API_KEY = oldKey;
    if (oldModel === undefined) delete process.env.META_MODEL_MODEL; else process.env.META_MODEL_MODEL = oldModel;
  });

  it('stays unavailable until a separate Meta Model API key is configured', async () => {
    delete process.env.META_MODEL_API_KEY;
    const provider = new MetaMuseProvider();
    expect(provider.isAvailable()).toBe(false);
    await expect(provider.generate({ prompt: 'Create a product description' })).resolves.toBeNull();
  });

  it('exposes the configured Muse Spark model without exposing credentials', () => {
    process.env.META_MODEL_API_KEY = 'test-only-key';
    process.env.META_MODEL_MODEL = 'muse-spark-1.3';
    const provider = new MetaMuseProvider();
    expect(provider.isAvailable()).toBe(true);
    expect(provider.modelName()).toBe('muse-spark-1.3');
    expect(provider.name).toBe('meta');
  });
});
