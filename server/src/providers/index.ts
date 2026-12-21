import type { AppConfig } from '../config.js';
import { LocalEmbeddingProvider } from './localEmbeddings.js';
import { createEmbeddingProvider, createLlmProvider } from './openai.js';
import type { EmbeddingProvider, LlmProvider } from './types.js';

export interface Providers {
  embeddingProvider: EmbeddingProvider;
  llmProvider: LlmProvider;
  llmConfigured: boolean;
  embeddingConfigured: boolean;
}

export function createProviders(config: AppConfig): Providers {
  const llmLabel = config.ai.llmProvider === 'groq' ? 'Groq' : 'OpenAI';

  const llmProvider = createLlmProvider({
    apiKey: config.ai.llmApiKey,
    baseURL: config.ai.llmBaseURL,
    model: config.ai.llmModel,
    timeoutMs: config.AI_TIMEOUT_MS,
    maxRetries: config.AI_MAX_RETRIES,
    missingEnvVar: config.ai.llmMissingEnvVar,
    providerLabel: llmLabel,
  });

  const embeddingProvider =
    config.ai.embeddingProvider === 'local'
      ? new LocalEmbeddingProvider({ model: config.ai.embeddingModel })
      : createEmbeddingProvider({
          apiKey: config.ai.embeddingApiKey,
          baseURL: config.ai.embeddingBaseURL,
          model: config.ai.embeddingModel,
          timeoutMs: config.AI_TIMEOUT_MS,
          maxRetries: config.AI_MAX_RETRIES,
          missingEnvVar: config.ai.embeddingMissingEnvVar,
          providerLabel: 'Embedding',
        });

  return {
    embeddingProvider,
    llmProvider,
    llmConfigured: config.ai.llmApiKey.length > 0,
    embeddingConfigured:
      config.ai.embeddingProvider === 'local' || config.ai.embeddingApiKey.length > 0,
  };
}
