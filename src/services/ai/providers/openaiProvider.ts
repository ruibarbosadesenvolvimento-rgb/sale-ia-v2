import OpenAI from 'openai';
import { AIProvider, AIRequest } from '../aiProvider';
import { safeAIProviderError } from './safeAIProviderError';

export class OpenAIProvider implements AIProvider {
  readonly name = 'openai' as const;

  private client: OpenAI | null = null;

  private get apiKey(): string {
    return process.env.OPENAI_API_KEY || '';
  }

  private get model(): string {
    return process.env.OPENAI_WEBSITE_MODEL || 'gpt-4o-mini';
  }

  modelName() { return this.model; }

  isAvailable(): boolean {
    return this.apiKey.length > 0;
  }

  private getClient(): OpenAI | null {
    if (!this.isAvailable()) {
      return null;
    }

    if (!this.client) {
      this.client = new OpenAI({
        apiKey: this.apiKey,
        timeout: Number(process.env.AI_PROVIDER_TIMEOUT_MS) || 30000,
        maxRetries: 0
      });
    }

    return this.client;
  }

  async generate(request: AIRequest): Promise<string | null> {
    const client = this.getClient();

    if (!client) {
      console.log('[AI:OpenAI] não configurado');
      return null;
    }

    try {
      const completion = await client.chat.completions.create({
        model: this.model,
        temperature: request.temperature ?? 0.7,
        ...(request.jsonMode ? { response_format: { type: 'json_object' as const } } : {}),
        messages: [
          {
            role: 'user',
            content: request.prompt
          }
        ]
      });

      const text = completion.choices?.[0]?.message?.content;

      if (!text) {
        console.warn('[AI:OpenAI] resposta vazia');
        return null;
      }

      console.log(`[AI:OpenAI] sucesso: ${this.model}`);

      return text;
    } catch (error: any) {
      console.warn(`[AI:OpenAI] request failed (${safeAIProviderError(error)})`);

      return null;
    }
  }
}
