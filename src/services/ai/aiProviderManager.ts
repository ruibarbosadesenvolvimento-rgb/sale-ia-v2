import { AIProvider, AIProviderName, AIRequest, AIGenerationResult } from './aiProvider';
import { GeminiProvider } from './providers/geminiProvider';
import { GroqProvider } from './providers/groqProvider';
import { OllamaProvider } from './providers/ollamaProvider';
import { QwenProvider } from './providers/qwenProvider';
import { OpenAIProvider } from './providers/openaiProvider';
import { MetaMuseProvider } from './providers/metaMuseProvider';

const VALID: AIProviderName[] = ['meta', 'gemini', 'groq', 'ollama', 'qwen', 'openai'];
export class AIProviderManager {
  private readonly providers: AIProvider[] = [new MetaMuseProvider(), new GeminiProvider(), new GroqProvider(), new OllamaProvider(), new QwenProvider(), new OpenAIProvider()];
  private get configuredOrder(): AIProviderName[] {
    const configured = process.env.AI_PROVIDER_ORDER || process.env.WEBSITE_AI_PROVIDER_ORDER || 'meta,gemini,groq,ollama,openai';
    const order = configured.split(',').map(v => v.trim().toLowerCase() as AIProviderName).filter(name => VALID.includes(name));
    return order.length ? [...new Set(order)] : ['meta', 'gemini', 'groq', 'ollama', 'openai'];
  }
  getAvailableProviders() {
    return this.providers.map(provider => {
      const enabled = provider.name !== 'qwen' || String(process.env.QWEN_ENABLED || '').toLowerCase() === 'true';
      return { name: provider.name, available: enabled && provider.isAvailable(), model: provider.modelName?.() || provider.name, enabled };
    });
  }
  async generateWithMetadata(request: AIRequest, preferredProvider?: AIProviderName): Promise<AIGenerationResult | null> {
    const order = preferredProvider ? [preferredProvider, ...this.configuredOrder.filter(name => name !== preferredProvider)] : this.configuredOrder;
    const allowFallback = String(process.env.AI_PROVIDER_FALLBACK_ENABLED ?? 'true').toLowerCase() === 'true';
    for (const name of order) {
      const provider = this.providers.find(item => item.name === name);
      if (!provider) continue;
      if (name === 'qwen' && String(process.env.QWEN_ENABLED || '').toLowerCase() !== 'true') continue;
      if (name !== order[0] && !allowFallback) break;
      if (!provider.isAvailable()) { if (name === order[0] && !allowFallback) return null; continue; }
      const retryCount = Math.min(2, Math.max(0, Number(process.env.AI_PROVIDER_RETRIES ?? 1) || 0));
      let text: string | null = null;
      for (let attempt = 0; attempt <= retryCount; attempt++) {
        try {
          text = await provider.generate(request);
        } catch (error) {
          const errorName = error instanceof Error ? error.name : 'UnknownError';
          console.warn(`[AI:Manager] provider ${provider.name} threw ${errorName}; attempt=${attempt + 1}`);
          text = null;
        }
        if (text) break;
        if (attempt < retryCount) await new Promise(resolve => setTimeout(resolve, 200 * (attempt + 1)));
      }
      if (text) return { text, provider: provider.name, model: provider.modelName?.() || provider.name, fallback: name !== order[0] };
      console.warn(`[AI:Manager] provider ${provider.name} failed after ${retryCount + 1} bounded attempt(s); fallback=${allowFallback}`);
    }
    return null;
  }
  async generate(request: AIRequest, preferredProvider?: AIProviderName): Promise<string | null> {
    return (await this.generateWithMetadata(request, preferredProvider))?.text ?? null;
  }
}
export const aiProviderManager = new AIProviderManager();
