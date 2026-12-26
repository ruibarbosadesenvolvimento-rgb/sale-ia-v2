import OpenAI from 'openai';
import { AIProvider, AIRequest } from '../aiProvider';
import { safeAIProviderError } from './safeAIProviderError';

export class GroqProvider implements AIProvider {
  readonly name = 'groq' as const;
  private get apiKey() { return process.env.GROQ_API_KEY || ''; }
  private get model() { return process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'; }
  isAvailable() { return Boolean(this.apiKey); }
  modelName() { return this.model; }
  async generate(request: AIRequest): Promise<string | null> {
    if (!this.isAvailable()) return null;
    try {
      const client = new OpenAI({ apiKey: this.apiKey, baseURL: 'https://api.groq.com/openai/v1', timeout: Number(process.env.AI_PROVIDER_TIMEOUT_MS) || 30000, maxRetries: 0 });
      const result = await client.chat.completions.create({ model: this.model, temperature: request.temperature ?? 0.7, ...(request.jsonMode ? { response_format: { type: 'json_object' as const } } : {}), messages: [{ role: 'user', content: request.prompt }] });
      return result.choices[0]?.message?.content || null;
    } catch (error) { console.warn(`[AI:${path.endsWith('groqProvider.ts')?'Groq':'Ollama'}] request failed (${safeAIProviderError(error)})`); return null; }
  }
}
