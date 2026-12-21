import { z } from 'zod';

export const NOTE_MAX_CHARS = 50_000;
export const URL_MAX_CHARS = 2_048;
export const TITLE_MAX_CHARS = 200;
export const QUESTION_MAX_CHARS = 2_000;

export const ingestNoteSchema = z
  .object({
    type: z.literal('note'),
    content: z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .min(1, 'Note content cannot be empty.')
          .max(NOTE_MAX_CHARS, `Note content exceeds ${NOTE_MAX_CHARS.toLocaleString()} characters.`),
      ),
    title: z
      .string()
      .transform((value) => value.trim())
      .pipe(z.string().max(TITLE_MAX_CHARS, `Title exceeds ${TITLE_MAX_CHARS} characters.`))
      .optional(),
  })
  .strict();

export const ingestUrlSchema = z
  .object({
    type: z.literal('url'),
    url: z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .min(1, 'URL cannot be empty.')
          .max(URL_MAX_CHARS, `URL exceeds ${URL_MAX_CHARS.toLocaleString()} characters.`)
          .url('Please enter a valid URL starting with http:// or https://.'),
      ),
    title: z
      .string()
      .transform((value) => value.trim())
      .pipe(z.string().max(TITLE_MAX_CHARS, `Title exceeds ${TITLE_MAX_CHARS} characters.`))
      .optional(),
  })
  .strict();

export const ingestRequestSchema = z.discriminatedUnion('type', [
  ingestNoteSchema,
  ingestUrlSchema,
]);

export const listItemsQuerySchema = z.object({
  type: z.enum(['note', 'url']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const itemIdParamsSchema = z.object({
  id: z.string().uuid('Invalid item ID format.'),
});

export const queryRequestSchema = z
  .object({
    question: z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .min(1, 'Question cannot be empty.')
          .max(QUESTION_MAX_CHARS, `Question exceeds ${QUESTION_MAX_CHARS.toLocaleString()} characters.`),
      ),
    topK: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export type IngestRequest = z.infer<typeof ingestRequestSchema>;
export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;
export type QueryRequest = z.infer<typeof queryRequestSchema>;
