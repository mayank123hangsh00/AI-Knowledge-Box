import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from './connection.js';
import { KnowledgeRepository } from './repository.js';

describe('KnowledgeRepository', () => {
  let db: SqliteDatabase;
  let repo: KnowledgeRepository;

  beforeEach(() => {
    db = openDatabase(':memory:');
    repo = new KnowledgeRepository(db);
  });

  afterEach(() => {
    db.close();
  });

  it('persists items and chunks transactionally and supports listing, filtering, and cascade delete', () => {
    const noteId = randomUUID();
    const urlId = randomUUID();

    repo.saveItemWithChunks(
      {
        id: noteId,
        sourceType: 'note',
        title: 'Note 1',
        sourceUrl: null,
        rawContent: 'SQLite stores embeddings cleanly as Float32 BLOBs.',
        contentHash: 'hash-1',
        charCount: 50,
        createdAt: '2026-12-22T00:00:01.000Z',
      },
      [
        {
          id: randomUUID(),
          chunkIndex: 0,
          content: 'SQLite stores embeddings cleanly as Float32 BLOBs.',
          startOffset: 0,
          endOffset: 50,
          embeddingModel: 'test-embed',
          embedding: [0.5, 0.5],
          createdAt: '2026-12-22T00:00:01.000Z',
        },
      ],
    );

    repo.saveItemWithChunks(
      {
        id: urlId,
        sourceType: 'url',
        title: 'URL 1',
        sourceUrl: 'https://example.com',
        rawContent: 'Example article body.',
        contentHash: 'hash-2',
        charCount: 21,
        createdAt: '2026-12-22T00:00:02.000Z',
      },
      [
        {
          id: randomUUID(),
          chunkIndex: 0,
          content: 'Example article body.',
          startOffset: 0,
          endOffset: 21,
          embeddingModel: 'test-embed',
          embedding: [1, 0],
          createdAt: '2026-12-22T00:00:02.000Z',
        },
      ],
    );

    const all = repo.listItems({ limit: 10, offset: 0 });
    expect(all.total).toBe(2);
    expect(all.items.map((i) => i.id)).toEqual([urlId, noteId]);

    const onlyNotes = repo.listItems({ type: 'note', limit: 10, offset: 0 });
    expect(onlyNotes.total).toBe(1);
    expect(onlyNotes.items[0]?.id).toBe(noteId);

    const detail = repo.getItemById(noteId);
    expect(detail?.rawContent).toContain('Float32 BLOBs');
    expect(detail?.contentHash).toBe('hash-1');

    expect(repo.deleteItemById(urlId)).toBe(true);
    expect(repo.getStats()).toEqual({ itemCount: 1, chunkCount: 1 });
    expect(repo.deleteItemById(urlId)).toBe(false);
  });

  it('rolls back item insert if inserting a chunk fails', () => {
    const itemId = randomUUID();
    expect(() =>
      repo.saveItemWithChunks(
        {
          id: itemId,
          sourceType: 'note',
          title: 'Broken',
          sourceUrl: null,
          rawContent: 'Should roll back.',
          contentHash: 'hash-bad',
          charCount: 17,
          createdAt: '2026-12-22T00:00:01.000Z',
        },
        [
          {
            id: randomUUID(),
            chunkIndex: 0,
            content: 'Chunk A',
            startOffset: 0,
            endOffset: 7,
            embeddingModel: 'test-embed',
            embedding: [1, 0],
            createdAt: '2026-12-22T00:00:01.000Z',
          },
          {
            // Duplicate chunkIndex violates UNIQUE(item_id, chunk_index)
            id: randomUUID(),
            chunkIndex: 0,
            content: 'Chunk B',
            startOffset: 7,
            endOffset: 14,
            embeddingModel: 'test-embed',
            embedding: [0, 1],
            createdAt: '2026-12-22T00:00:01.000Z',
          },
        ],
      ),
    ).toThrow();

    expect(repo.getStats()).toEqual({ itemCount: 0, chunkCount: 0 });
  });
});
