import cors from 'cors';
import express, { type Express } from 'express';
import type { AppConfig } from './config.js';
import type { KnowledgeRepository } from './db/repository.js';
import type { Logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestContext } from './middleware/requestContext.js';
import type { EmbeddingProvider, LlmProvider } from './providers/types.js';
import { createHealthRouter } from './routes/health.js';
import { createIngestRouter } from './routes/ingest.js';
import { createItemsRouter } from './routes/items.js';
import { createQueryRouter } from './routes/query.js';
import { IngestionService } from './services/ingestion.js';
import { RagService } from './services/rag.js';
import type { UrlFetchOptions } from './services/urlFetcher.js';

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  repository: KnowledgeRepository;
  embeddingProvider: EmbeddingProvider;
  llmProvider: LlmProvider;
  aiConfigured: boolean;
  llmConfigured?: boolean;
  embeddingConfigured?: boolean;
  urlFetchOptions?: Partial<UrlFetchOptions>;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  const allowedOrigins = deps.config.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.disable('x-powered-by');
  app.use(createRequestContext(deps.logger));
  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : false,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      exposedHeaders: ['X-Request-Id'],
    }),
  );
  app.use(express.json({ limit: '256kb' }));

  const ingestionService = new IngestionService({
    repository: deps.repository,
    embeddingProvider: deps.embeddingProvider,
    config: deps.config,
    urlFetchOptions: deps.urlFetchOptions,
  });

  const ragService = new RagService({
    repository: deps.repository,
    embeddingProvider: deps.embeddingProvider,
    llmProvider: deps.llmProvider,
    config: deps.config,
  });

  app.use(
    createHealthRouter({
      repository: deps.repository,
      embeddingModel: deps.embeddingProvider.model,
      llmModel: deps.llmProvider.model,
      llmProvider: deps.config.ai.llmProvider,
      aiConfigured: deps.aiConfigured,
      llmConfigured: deps.llmConfigured ?? deps.aiConfigured,
      embeddingConfigured: deps.embeddingConfigured ?? deps.aiConfigured,
    }),
  );
  app.use(createIngestRouter(ingestionService));
  app.use(createItemsRouter(deps.repository));
  app.use(createQueryRouter(ragService));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
