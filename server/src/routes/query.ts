import { Router } from 'express';
import { queryRequestSchema, type QueryRequest } from '../lib/schemas.js';
import { validateBody } from '../middleware/validate.js';
import type { RagService } from '../services/rag.js';

export function createQueryRouter(ragService: RagService): Router {
  const router = Router();

  router.post('/query', validateBody(queryRequestSchema), async (req, res, next) => {
    try {
      const { question, topK } = req.body as QueryRequest;
      const result = await ragService.query(question, topK, req.log);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
