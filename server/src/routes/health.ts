import { Router } from 'express';
import type { KnowledgeRepository } from '../db/repository.js';

export interface HealthRouteDeps {
  repository: KnowledgeRepository;
  embeddingModel: string;
  llmModel: string;
  llmProvider: string;
  aiConfigured: boolean;
  llmConfigured: boolean;
  embeddingConfigured: boolean;
}

export function createHealthRouter(deps: HealthRouteDeps): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    try {
      const stats = deps.repository.getStats();
      res.status(200).json({
        status: 'ok',
        db: 'ok',
        aiConfigured: deps.aiConfigured,
        llmConfigured: deps.llmConfigured,
        embeddingConfigured: deps.embeddingConfigured,
        llmProvider: deps.llmProvider,
        itemCount: stats.itemCount,
        chunkCount: stats.chunkCount,
        embeddingModel: deps.embeddingModel,
        llmModel: deps.llmModel,
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        db: 'error',
        aiConfigured: deps.aiConfigured,
        llmConfigured: deps.llmConfigured,
        embeddingConfigured: deps.embeddingConfigured,
        llmProvider: deps.llmProvider,
        embeddingModel: deps.embeddingModel,
        llmModel: deps.llmModel,
      });
    }
  });

  return router;
}
