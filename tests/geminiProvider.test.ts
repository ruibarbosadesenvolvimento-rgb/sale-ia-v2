import { GeminiProvider } from '../src/services/ai/providers/geminiProvider';

describe('Gemini provider model fallback', () => {
  const originalModel = process.env.GEMINI_WEBSITE_MODEL;

  afterEach(() => {
    if (originalModel === undefined) delete process.env.GEMINI_WEBSITE_MODEL;
    else process.env.GEMINI_WEBSITE_MODEL = originalModel;
  });

  it('keeps the configured model first and tries current fallback models', () => {
    process.env.GEMINI_WEBSITE_MODEL = 'gemini-2.0-flash';
    const provider: any = new GeminiProvider();
    expect(provider.candidateModels).toEqual([
      'gemini-2.0-flash',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
  });

  it('uses a current default model when no model is configured', () => {
    delete process.env.GEMINI_WEBSITE_MODEL;
    const provider = new GeminiProvider();
    expect(provider.modelName()).toBe('gemini-3.8-flash');
  });
});
