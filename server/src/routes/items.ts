import { Router } from 'express';
import type { KnowledgeRepository } from '../db/repository.js';
import { NotFoundError } from '../lib/errors.js';
import { itemIdParamsSchema, listItemsQuerySchema } from '../lib/schemas.js';
import { validateWith } from '../middleware/validate.js';

export function createItemsRouter(repository: KnowledgeRepository): Router {
  const router = Router();

  router.get('/items', (req, res, next) => {
    try {
      const query = validateWith(listItemsQuerySchema, req.query, 'Invalid query parameters.');
      const { items, total } = repository.listItems(query);
      res.status(200).json({
        items,
        total,
        limit: query.limit,
        offset: query.offset,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/items/:id', (req, res, next) => {
    try {
      const { id } = validateWith(itemIdParamsSchema, req.params, 'Invalid item ID.');
      const item = repository.getItemById(id);
      if (!item) {
        throw new NotFoundError(`No saved item found with ID "${id}".`);
      }
      res.status(200).json({ item });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/items/:id', (req, res, next) => {
    try {
      const { id } = validateWith(itemIdParamsSchema, req.params, 'Invalid item ID.');
      const deleted = repository.deleteItemById(id);
      if (!deleted) {
        throw new NotFoundError(`No saved item found with ID "${id}".`);
      }
      req.log.info({ itemId: id }, 'deleted item');
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
