import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase, type SqliteDatabase } from './db/connection.js';
import { KnowledgeRepository } from './db/repository.js';
import { UpstreamError } from './lib/errors.js';
import { createLogger } from './lib/logger.js';
import type { EmbeddingProvider, LlmProvider } from './providers/types.js';

function fakeEmbedVector(text: string): number[] {
  const lower = text.toLowerCase();
  if (lower.includes('sqlite') || lower.includes('vector') || lower.includes('database')) {
    return [1, 0, 0];
  }
  if (lower.includes('react') || lower.includes('frontend') || lower.includes('hooks')) {
    return [0, 1, 0];
  }
  return [0, 0, 1];
}

function createTestContext(overrides: {
  embeddingModel?: string;
  embedImpl?: (texts: string[]) => Promise<number[][]>;
  llmImpl?: LlmProvider['generate'];
  fetchImpl?: typeof fetch;
} = {}) {
  const db = openDatabase(':memory:');
  const repository = new KnowledgeRepository(db);
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_PATH: ':memory:',
    RAG_MIN_SIMILARITY: '0.5',
    CHUNK_MAX_CHARS: '400',
    CHUNK_OVERLAP_CHARS: '80',
  });

  const embeddingProvider: EmbeddingProvider = {
    model: overrides.embeddingModel ?? 'fake-embed-v1',
    embed: overrides.embedImpl ?? vi.fn(async (texts: string[]) => texts.map(fakeEmbedVector)),
  };

  const llmGenerate =
    overrides.llmImpl ??
    vi.fn(async () => 'SQLite stores vectors as Float32 BLOBs [1].');

  const llmProvider: LlmProvider = {
    model: 'fake-llm-v1',
    generate: llmGenerate,
  };

  const app = createApp({
    config,
    logger: createLogger({ level: 'silent' }),
    repository,
    embeddingProvider,
    llmProvider,
    aiConfigured: true,
    urlFetchOptions: {
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchImpl: overrides.fetchImpl,
    },
  });

  return { app, db, repository, embeddingProvider, llmGenerate };
}

describe('AI Knowledge Inbox API', () => {
  const dbs: SqliteDatabase[] = [];
  afterEach(() => {
    while (dbs.length > 0) {
      dbs.pop()?.close();
    }
  });

  it('reports health with item/chunk stats and propagates X-Request-Id', async () => {
    const { app, db } = createTestContext();
    dbs.push(db);

    const res = await request(app).get('/health').set('X-Request-Id', 'trace-123');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('trace-123');
    expect(res.body).toEqual({
      status: 'ok',
      db: 'ok',
      aiConfigured: true,
      llmConfigured: true,
      embeddingConfigured: true,
      llmProvider: 'groq',
      itemCount: 0,
      chunkCount: 0,
      embeddingModel: 'fake-embed-v1',
      llmModel: 'fake-llm-v1',
    });
  });

  it('short-circuits POST /query on an empty inbox without calling the LLM', async () => {
    const { app, db, llmGenerate } = createTestContext();
    dbs.push(db);

    const res = await request(app).post('/query').send({ question: 'What is SQLite?' });
    expect(res.status).toBe(200);
    expect(res.body.sources).toEqual([]);
    expect(res.body.answer).toMatch(/empty/i);
    expect(llmGenerate).not.toHaveBeenCalled();
  });

  it('ingests notes and URLs, lists/filters/deletes items, and returns cited RAG answers', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        '<html><head><title>React Hooks Doc</title></head><body><p>React hooks manage component state and side effects cleanly.</p></body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
    );
    const { app, db, llmGenerate } = createTestContext({ fetchImpl });
    dbs.push(db);

    // 1. Ingest a note
    const noteRes = await request(app).post('/ingest').send({
      type: 'note',
      content: 'We chose SQLite with Float32 BLOBs for zero-infra vector storage.',
    });
    expect(noteRes.status).toBe(201);
    expect(noteRes.body.item.sourceType).toBe('note');
    expect(noteRes.body.item.chunkCount).toBe(1);
    const noteId: string = noteRes.body.item.id;

    // 2. Ingest a URL
    const urlRes = await request(app).post('/ingest').send({
      type: 'url',
      url: 'https://example.com/react-hooks',
    });
    expect(urlRes.status).toBe(201);
    expect(urlRes.body.item.title).toBe('React Hooks Doc');
    expect(urlRes.body.item.sourceUrl).toBe('https://example.com/react-hooks');

    // 3. List & filter items
    const listAll = await request(app).get('/items?limit=1&offset=0');
    expect(listAll.status).toBe(200);
    expect(listAll.body.total).toBe(2);
    expect(listAll.body.items).toHaveLength(1);

    const listUrls = await request(app).get('/items?type=url');
    expect(listUrls.status).toBe(200);
    expect(listUrls.body.total).toBe(1);
    expect(listUrls.body.items[0].sourceType).toBe('url');

    // 4. Inspect full item detail
    const detail = await request(app).get(`/items/${noteId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.item.rawContent).toContain('Float32 BLOBs');

    // 5. Grounded RAG query
    const queryRes = await request(app).post('/query').send({
      question: 'How does the database store vectors?',
      topK: 3,
    });
    expect(queryRes.status).toBe(200);
    expect(queryRes.body.answer).toContain('[1]');
    expect(queryRes.body.sources).toHaveLength(1);
    expect(queryRes.body.sources[0]).toMatchObject({
      citation: 1,
      itemId: noteId,
      sourceType: 'note',
      score: 1,
    });
    expect(queryRes.body.meta.latencyMs).toHaveProperty('total');
    expect(llmGenerate).toHaveBeenCalledTimes(1);

    // 6. Unrelated query below threshold abstains without invoking LLM
    const abstainRes = await request(app).post('/query').send({
      question: 'What is the weather on Mars?',
    });
    expect(abstainRes.status).toBe(200);
    expect(abstainRes.body.sources).toEqual([]);
    expect(llmGenerate).toHaveBeenCalledTimes(1);

    // 7. Delete item
    const delRes = await request(app).delete(`/items/${noteId}`);
    expect(delRes.status).toBe(204);
    const missing = await request(app).get(`/items/${noteId}`);
    expect(missing.status).toBe(404);
  });

  it('leaves no partial item in SQLite when embedding fails', async () => {
    const { app, db, repository } = createTestContext({
      embedImpl: async () => {
        throw new UpstreamError('AI_PROVIDER_ERROR', 'OpenAI unavailable');
      },
    });
    dbs.push(db);

    const res = await request(app).post('/ingest').send({
      type: 'note',
      content: 'This should not persist if embedding fails.',
    });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('AI_PROVIDER_ERROR');
    expect(res.body.error.requestId).toBeTruthy();
    expect(repository.getStats()).toEqual({ itemCount: 0, chunkCount: 0 });
  });

  it('validates inputs, blocks SSRF URLs, and handles malformed JSON and unknown routes', async () => {
    const { app, db } = createTestContext();
    dbs.push(db);

    const emptyNote = await request(app).post('/ingest').send({ type: 'note', content: '   ' });
    expect(emptyNote.status).toBe(400);
    expect(emptyNote.body.error.code).toBe('VALIDATION_ERROR');

    const extraField = await request(app)
      .post('/ingest')
      .send({ type: 'note', content: 'ok', unexpected: true });
    expect(extraField.status).toBe(400);

    const ssrf = await request(app).post('/ingest').send({
      type: 'url',
      url: 'http://127.0.0.1:3001/health',
    });
    expect(ssrf.status).toBe(400);

    const badId = await request(app).get('/items/not-a-uuid');
    expect(badId.status).toBe(400);

    const malformed = await request(app)
      .post('/query')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('INVALID_JSON');

    const notFound = await request(app).get('/unknown-route');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('returns 409 when all stored chunks belong to a different embedding model', async () => {
    const ctx = createTestContext({ embeddingModel: 'model-a' });
    dbs.push(ctx.db);

    await request(ctx.app).post('/ingest').send({
      type: 'note',
      content: 'SQLite persistence note.',
    });

    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', DATABASE_PATH: ':memory:' });
    const appWithModelB = createApp({
      config,
      logger: createLogger({ level: 'silent' }),
      repository: ctx.repository,
      embeddingProvider: {
        model: 'model-b',
        embed: async (texts) => texts.map(fakeEmbedVector),
      },
      llmProvider: { model: 'fake-llm-v1', generate: async () => 'answer' },
      aiConfigured: true,
    });

    const res = await request(appWithModelB).post('/query').send({ question: 'SQLite?' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMBEDDING_MODEL_MISMATCH');
  });
});
