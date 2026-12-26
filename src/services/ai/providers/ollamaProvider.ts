import OpenAI from 'openai';
import { AIProvider, AIRequest } from '../aiProvider';
import { safeAIProviderError } from './safeAIProviderError';

export class OllamaProvider implements AIProvider {
  readonly name = 'ollama' as const;
  private get baseURL() { return process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1'; }
  private get model() { return process.env.OLLAMA_MODEL || 'llama3.2'; }
  isAvailable() { return String(process.env.OLLAMA_ENABLED || '').toLowerCase() === 'true'; }
  modelName() { return this.model; }
  async generate(request: AIRequest): Promise<string | null> {
    if (!this.isAvailable()) return null;
    try {
      const client = new OpenAI({ apiKey: 'ollama-local', baseURL: this.baseURL, timeout: Number(process.env.AI_PROVIDER_TIMEOUT_MS) || 30000, maxRetries: 0 });
      const result = await client.chat.completions.create({ model: this.model, temperature: request.temperature ?? 0.7, ...(request.jsonMode ? { response_format: { type: 'json_object' as const } } : {}), messages: [{ role: 'user', content: request.prompt }] });
      return result.choices[0]?.message?.content || null;
    } catch (error) { console.warn(`[AI:${path.endsWith('groqProvider.ts')?'Groq':'Ollama'}] request failed (${safeAIProviderError(error)})`); return null; }
  }
}
