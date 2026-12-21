import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Logger } from '../lib/logger.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      log: Logger;
    }
  }
}

const SAFE_REQUEST_ID = /^[a-zA-Z0-9_-]{1,64}$/;

export function createRequestContext(baseLogger: Logger): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const incoming = req.header('x-request-id');
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    const startTime = performance.now();

    req.requestId = requestId;
    req.log = baseLogger.child({ requestId });
    res.setHeader('X-Request-Id', requestId);

    res.on('finish', () => {
      const durationMs = Math.round(performance.now() - startTime);
      const payload = {
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs,
      };
      if (res.statusCode >= 500) {
        req.log.error(payload, 'http request failed');
      } else if (res.statusCode >= 400) {
        req.log.warn(payload, 'http request rejected');
      } else {
        req.log.info(payload, 'http request completed');
      }
    });

    next();
  };
}
