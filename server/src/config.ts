import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverRoot = resolve(__dirname, '..');
const repoRoot = resolve(serverRoot, '..');

// Load repo-root .env first, then server/.env if present (never overrides real env vars)
const rootEnv = resolve(repoRoot, '.env');
if (existsSync(rootEnv)) {
  dotenv.config({ path: rootEnv });
}
const localEnv = resolve(serverRoot, '.env');
if (existsSync(localEnv)) {
  dotenv.config({ path: localEnv });
}

const optionalUrl = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().url().optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_PATH: z.string().default('./data/inbox.db'),

  // LLM settings (Groq default, OpenAI optional)
  LLM_PROVIDER: z.enum(['groq', 'openai']).optional(),
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_BASE_URL: z.string().url().default('https://api.groq.com/openai/v1'),
  GROQ_CHAT_MODEL: z.string().min(1).default('openai/gpt-oss-120b'),

  // OpenAI / OpenAI-compatible fallback
  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_BASE_URL: optionalUrl,
  OPENAI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
  OPENAI_CHAT_MODEL: z.string().min(1).default('gpt-4o-mini'),

  // Dedicated embeddings override (Groq has no /embeddings endpoint)
  EMBEDDING_PROVIDER: z.enum(['local', 'openai']).optional(),
  LOCAL_EMBEDDING_MODEL: z.string().min(1).default('Xenova/all-MiniLM-L6-v2'),
  EMBEDDING_API_KEY: z.string().optional().default(''),
  EMBEDDING_BASE_URL: optionalUrl,
  EMBEDDING_MODEL: z.string().optional().default(''),

  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),

  CHUNK_MAX_CHARS: z.coerce.number().int().min(200).max(8000).default(1200),
  CHUNK_OVERLAP_CHARS: z.coerce.number().int().min(0).max(2000).default(200),
  RAG_DEFAULT_TOP_K: z.coerce.number().int().min(1).max(10).default(5),
  RAG_MIN_SIMILARITY: z.coerce.number().min(-1).max(1).default(0.2),

  URL_FETCH_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  URL_FETCH_MAX_BYTES: z.coerce.number().int().min(1024).max(10 * 1024 * 1024).default(2 * 1024 * 1024),
  URL_FETCH_MAX_REDIRECTS: z.coerce.number().int().min(0).max(10).default(5),
});

export interface ResolvedAiConfig {
  llmProvider: 'groq' | 'openai';
  llmApiKey: string;
  llmBaseURL?: string;
  llmModel: string;
  llmMissingEnvVar: string;
  embeddingProvider: 'local' | 'openai';
  embeddingApiKey: string;
  embeddingBaseURL?: string;
  embeddingModel: string;
  embeddingMissingEnvVar: string;
}

export type AppConfig = z.infer<typeof envSchema> & {
  resolvedDatabasePath: string;
  ai: ResolvedAiConfig;
};

export function loadConfig(overrides: Partial<NodeJS.ProcessEnv> = {}): AppConfig {
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(merged);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const data = parsed.data;
  if (data.CHUNK_OVERLAP_CHARS >= data.CHUNK_MAX_CHARS) {
    throw new Error(
      `Invalid environment configuration: CHUNK_OVERLAP_CHARS (${data.CHUNK_OVERLAP_CHARS}) must be less than CHUNK_MAX_CHARS (${data.CHUNK_MAX_CHARS})`,
    );
  }

  const resolvedDatabasePath =
    data.DATABASE_PATH === ':memory:'
      ? ':memory:'
      : resolve(serverRoot, data.DATABASE_PATH);

  const llmProvider: 'groq' | 'openai' =
    data.LLM_PROVIDER ?? (data.GROQ_API_KEY.trim() ? 'groq' : data.OPENAI_API_KEY.trim() ? 'openai' : 'groq');

  const resolvedEmbeddingKey = data.EMBEDDING_API_KEY.trim() || data.OPENAI_API_KEY.trim();
  const embeddingProvider: 'local' | 'openai' =
    data.EMBEDDING_PROVIDER ?? (resolvedEmbeddingKey ? 'openai' : 'local');

  const embeddingModel =
    embeddingProvider === 'local'
      ? data.EMBEDDING_MODEL.trim() || data.LOCAL_EMBEDDING_MODEL
      : data.EMBEDDING_MODEL.trim() || data.OPENAI_EMBEDDING_MODEL;

  const ai: ResolvedAiConfig =
    llmProvider === 'groq'
      ? {
          llmProvider: 'groq',
          llmApiKey: data.GROQ_API_KEY.trim(),
          llmBaseURL: data.GROQ_BASE_URL,
          llmModel: data.GROQ_CHAT_MODEL,
          llmMissingEnvVar: 'GROQ_API_KEY',
          embeddingProvider,
          embeddingApiKey: resolvedEmbeddingKey,
          embeddingBaseURL: data.EMBEDDING_BASE_URL ?? data.OPENAI_BASE_URL,
          embeddingModel,
          embeddingMissingEnvVar: 'EMBEDDING_API_KEY (or OPENAI_API_KEY)',
        }
      : {
          llmProvider: 'openai',
          llmApiKey: data.OPENAI_API_KEY.trim(),
          llmBaseURL: data.OPENAI_BASE_URL,
          llmModel: data.OPENAI_CHAT_MODEL,
          llmMissingEnvVar: 'OPENAI_API_KEY',
          embeddingProvider,
          embeddingApiKey: resolvedEmbeddingKey,
          embeddingBaseURL: data.EMBEDDING_BASE_URL ?? data.OPENAI_BASE_URL,
          embeddingModel,
          embeddingMissingEnvVar: 'EMBEDDING_API_KEY (or OPENAI_API_KEY)',
        };

  return {
    ...data,
    resolvedDatabasePath,
    ai,
  };
}
