import { Router } from 'express';
import { ingestRequestSchema, type IngestRequest } from '../lib/schemas.js';
import { validateBody } from '../middleware/validate.js';
import type { IngestionService } from '../services/ingestion.js';

export function createIngestRouter(ingestionService: IngestionService): Router {
  const router = Router();

  router.post('/ingest', validateBody(ingestRequestSchema), async (req, res, next) => {
    try {
      const payload = req.body as IngestRequest;
      const item = await ingestionService.ingest(payload, req.log);
      res.status(201).json({ item });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
