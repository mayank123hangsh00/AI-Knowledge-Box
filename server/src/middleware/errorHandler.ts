import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

interface BodyParserError {
  type?: string;
  status?: number;
}

export const notFoundHandler: RequestHandler = (req, res) => {
  const payload: ErrorEnvelope = {
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `No route matches ${req.method} ${req.path}.`,
      requestId: req.requestId ?? 'unknown',
    },
  };
  res.status(404).json(payload);
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = req.requestId ?? 'unknown';

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      req.log?.error({ err, code: err.code, statusCode: err.statusCode }, err.message);
    } else {
      req.log?.warn({ code: err.code, statusCode: err.statusCode }, err.message);
    }
    const payload: ErrorEnvelope = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
        requestId,
      },
    };
    res.status(err.statusCode).json(payload);
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.map(String).join('.') || 'body',
      message: issue.message,
    }));
    const payload: ErrorEnvelope = {
      error: {
        code: 'VALIDATION_ERROR',
        message: details[0]?.message ?? 'Invalid request input.',
        details: { issues: details },
        requestId,
      },
    };
    res.status(400).json(payload);
    return;
  }

  const parserErr = err as BodyParserError;
  if (parserErr?.type === 'entity.too.large') {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds maximum allowed size.',
        requestId,
      },
    } satisfies ErrorEnvelope);
    return;
  }

  if (err instanceof SyntaxError && parserErr?.status === 400) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Request body contains malformed JSON.',
        requestId,
      },
    } satisfies ErrorEnvelope);
    return;
  }

  req.log?.error({ err }, 'unhandled server error');
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Check server logs with the request ID.',
      requestId,
    },
  } satisfies ErrorEnvelope);
};
