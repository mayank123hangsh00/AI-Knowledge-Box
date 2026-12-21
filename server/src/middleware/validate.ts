import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { ValidationError } from '../lib/errors.js';

function formatZodIssues(issues: readonly { path: PropertyKey[]; message: string }[]) {
  return issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : 'body',
    message: issue.message,
  }));
}

export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = formatZodIssues(result.error.issues);
      next(new ValidationError(details[0]?.message ?? 'Invalid request body.', { issues: details }));
      return;
    }
    req.body = result.data;
    next();
  };
}

export function validateWith<T>(schema: ZodType<T>, value: unknown, fallbackMessage: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const details = formatZodIssues(result.error.issues);
    throw new ValidationError(details[0]?.message ?? fallbackMessage, { issues: details });
  }
  return result.data;
}
