import OpenAI from 'openai';
import { AIProvider, AIRequest } from '../aiProvider';
import { safeAIProviderError } from './safeAIProviderError';

export class MetaMuseProvider implements AIProvider {
  readonly name = 'meta' as const;
  private get apiKey() { return process.env.META_MODEL_API_KEY || ''; }
  private get model() { return process.env.META_MODEL_MODEL || 'muse-spark-1.3'; }
  private get baseURL() { return (process.env.META_MODEL_API_BASE_URL || 'https://api.meta.ai/v1').replace(/\/+$/, ''); }

  isAvailable() { return Boolean(this.apiKey); }
  modelName() { return this.model; }

  async generate(request: AIRequest): Promise<string | null> {
    if (!this.isAvailable()) return null;
    try {
      const client = new OpenAI({
        apiKey: this.apiKey,
        baseURL: this.baseURL,
        timeout: Number(process.env.AI_PROVIDER_TIMEOUT_MS) || 30000,
        maxRetries: 0,
      });
      const result = await client.chat.completions.create({
        model: this.model,
        temperature: request.temperature ?? 0.7,
        ...(request.jsonMode ? { response_format: { type: 'json_object' as const } } : {}),
        messages: [
          ...(request.context ? [{ role: 'system' as const, content: request.context }] : []),
          { role: 'user' as const, content: request.prompt },
        ],
      });
      return result.choices[0]?.message?.content || null;
    } catch (error) {
      console.warn(`[AI:MetaMuse] request failed (${safeAIProviderError(error)})`);
      return null;
    }
  }
}
