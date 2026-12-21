import OpenAI from 'openai';
import { ConfigError, UpstreamError, UpstreamTimeoutError } from '../lib/errors.js';
import type { ChatMessage, EmbeddingProvider, LlmProvider } from './types.js';

export interface EndpointOptions {
  apiKey: string;
  baseURL?: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  missingEnvVar: string;
  providerLabel: string;
}

const EMBEDDING_BATCH_SIZE = 64;

function buildClient(options: EndpointOptions): OpenAI | null {
  const key = options.apiKey.trim();
  if (!key) return null;
  return new OpenAI({
    apiKey: key,
    baseURL: options.baseURL,
    timeout: options.timeoutMs,
    maxRetries: options.maxRetries,
  });
}

function ensureClient(
  client: OpenAI | null,
  operation: 'embedding' | 'chat',
  missingEnvVar: string,
): OpenAI {
  if (!client) {
    const extraHint =
      operation === 'embedding'
        ? ' Note: Groq does not provide an embeddings endpoint, so set EMBEDDING_API_KEY (e.g. Gemini, OpenAI, or local Ollama).'
        : '';
    throw new ConfigError(
      'AI_NOT_CONFIGURED',
      `${missingEnvVar} is not configured. Add it to your .env file and restart the server.${extraHint}`,
    );
  }
  return client;
}

function mapOpenAIError(
  operation: 'embedding' | 'chat',
  providerLabel: string,
  missingEnvVar: string,
  error: unknown,
): never {
  if (error instanceof ConfigError || error instanceof UpstreamError || error instanceof UpstreamTimeoutError) {
    throw error;
  }

  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    throw new UpstreamTimeoutError(
      'AI_TIMEOUT',
      `The ${providerLabel} ${operation} request timed out. Please try again.`,
      undefined,
      error,
    );
  }

  if (error instanceof OpenAI.APIError) {
    const status = error.status;
    if (status === 401 || status === 403) {
      throw new UpstreamError(
        'AI_AUTH_ERROR',
        `${providerLabel} ${operation} authentication failed. Verify ${missingEnvVar} and model permissions.`,
        { upstreamStatus: status },
        error,
      );
    }
    if (status === 429) {
      throw new UpstreamError(
        'AI_RATE_LIMITED',
        `${providerLabel} ${operation} rate limit or quota exceeded. Please retry shortly.`,
        { upstreamStatus: status },
        error,
      );
    }
    throw new UpstreamError(
      'AI_PROVIDER_ERROR',
      `${providerLabel} ${operation} request failed (HTTP ${status ?? 'unknown'}): ${error.message}`,
      { upstreamStatus: status },
      error,
    );
  }

  const message = error instanceof Error ? error.message : 'Unknown AI provider error';
  throw new UpstreamError(
    'AI_PROVIDER_ERROR',
    `${providerLabel} ${operation} request failed: ${message}`,
    undefined,
    error,
  );
}

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  public readonly model: string;

  constructor(
    private readonly client: OpenAI | null,
    model: string,
    private readonly missingEnvVar = 'EMBEDDING_API_KEY (or OPENAI_API_KEY)',
    private readonly providerLabel = 'Embedding',
  ) {
    this.model = model;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    const client = ensureClient(this.client, 'embedding', this.missingEnvVar);
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
      try {
        const response = await client.embeddings.create({
          model: this.model,
          input: batch,
        });

        const sorted = [...response.data].sort((a, b) => a.index - b.index);
        if (sorted.length !== batch.length) {
          throw new UpstreamError(
            'AI_INVALID_RESPONSE',
            `Expected ${batch.length} embeddings from provider, received ${sorted.length}.`,
          );
        }

        for (const item of sorted) {
          if (!Array.isArray(item.embedding) || item.embedding.length === 0) {
            throw new UpstreamError(
              'AI_INVALID_RESPONSE',
              'Received an empty embedding vector from provider.',
            );
          }
          results.push(item.embedding);
        }
      } catch (error) {
        mapOpenAIError('embedding', this.providerLabel, this.missingEnvVar, error);
      }
    }

    return results;
  }
}

export class OpenAILlmProvider implements LlmProvider {
  public readonly model: string;

  constructor(
    private readonly client: OpenAI | null,
    model: string,
    private readonly missingEnvVar = 'GROQ_API_KEY',
    private readonly providerLabel = 'LLM',
  ) {
    this.model = model;
  }

  async generate(messages: ChatMessage[]): Promise<string> {
    const client = ensureClient(this.client, 'chat', this.missingEnvVar);
    try {
      const response = await client.chat.completions.create({
        model: this.model,
        temperature: 0.2,
        messages,
      });

      const content = response.choices[0]?.message?.content?.trim();
      if (!content) {
        throw new UpstreamError(
          'AI_INVALID_RESPONSE',
          `The ${this.providerLabel} provider returned an empty answer.`,
        );
      }
      return content;
    } catch (error) {
      mapOpenAIError('chat', this.providerLabel, this.missingEnvVar, error);
    }
  }
}

export function createEmbeddingProvider(options: EndpointOptions): EmbeddingProvider {
  return new OpenAIEmbeddingProvider(
    buildClient(options),
    options.model,
    options.missingEnvVar,
    options.providerLabel,
  );
}

export function createLlmProvider(options: EndpointOptions): LlmProvider {
  return new OpenAILlmProvider(
    buildClient(options),
    options.model,
    options.missingEnvVar,
    options.providerLabel,
  );
}
