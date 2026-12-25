import axios from 'axios';
import { GeminiProvider } from '../src/services/ai/providers/geminiProvider';

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

describe('Gemini provider model fallback', () => {
  const originalModel = process.env.GEMINI_WEBSITE_MODEL;
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => jest.clearAllMocks());

  afterEach(() => {
    if (originalModel === undefined) delete process.env.GEMINI_WEBSITE_MODEL;
    else process.env.GEMINI_WEBSITE_MODEL = originalModel;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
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

  it('reports the model that actually succeeded after fallback', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_WEBSITE_MODEL = 'gemini-2.0-flash';
    (axios.post as jest.Mock)
      .mockRejectedValueOnce({ response: { status: 404, data: { error: { message: 'model not found' } } } })
      .mockResolvedValueOnce({ data: { candidates: [{ content: { parts: [{ text: '{\"ok\":true}' }] } }] } });
    const provider = new GeminiProvider();
    await expect(provider.generate({ prompt: 'test' })).resolves.toBe('{\"ok\":true}');
    expect(provider.modelName()).toBe('gemini-3.8-flash');
    expect(axios.post).toHaveBeenCalledTimes(2);
  });

  it('uses a current default model when no model is configured', () => {
    delete process.env.GEMINI_WEBSITE_MODEL;
    const provider = new GeminiProvider();
    expect(provider.modelName()).toBe('gemini-3.8-flash');
  });
});
