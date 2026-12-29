export type AIProviderName =
  | 'gemini'
  | 'groq'
  | 'ollama'
  | 'qwen'
  | 'openai'
  | 'meta';

export interface AIGenerationResult {
  text: string;
  provider: AIProviderName;
  model: string;
  fallback: boolean;
}

export interface AIRequest {
  prompt: string;
  temperature?: number;
  jsonMode?: boolean;
  context?: string;
}

export interface AIProvider {
  readonly name: AIProviderName;
  isAvailable(): boolean;
  generate(request: AIRequest): Promise<string | null>;
  modelName?(): string;
}
