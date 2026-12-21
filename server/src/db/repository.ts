import type { SqliteDatabase } from './connection.js';
import { runInTransaction } from './connection.js';
import { decodeEmbedding, encodeEmbedding } from '../lib/vector.js';

export type SourceType = 'note' | 'url';

export interface ItemSummary {
  id: string;
  sourceType: SourceType;
  title: string;
  sourceUrl: string | null;
  preview: string;
  charCount: number;
  chunkCount: number;
  createdAt: string;
}

export interface ItemDetail extends ItemSummary {
  rawContent: string;
  contentHash: string;
}

export interface NewItemRecord {
  id: string;
  sourceType: SourceType;
  title: string;
  sourceUrl: string | null;
  rawContent: string;
  contentHash: string;
  charCount: number;
  createdAt: string;
}

export interface NewChunkRecord {
  id: string;
  chunkIndex: number;
  content: string;
  startOffset: number;
  endOffset: number;
  embeddingModel: string;
  embedding: readonly number[];
  createdAt: string;
}

export interface StoredChunkWithMeta {
  id: string;
  itemId: string;
  chunkIndex: number;
  content: string;
  startOffset: number;
  endOffset: number;
  embeddingModel: string;
  embeddingDim: number;
  embedding: Float32Array;
  itemTitle: string;
  sourceType: SourceType;
  sourceUrl: string | null;
  itemCreatedAt: string;
}

export interface ListItemsOptions {
  type?: SourceType;
  limit: number;
  offset: number;
}

export interface InboxStats {
  itemCount: number;
  chunkCount: number;
}

interface RawItemRow {
  id: string;
  source_type: SourceType;
  title: string;
  source_url: string | null;
  raw_content: string;
  content_hash: string;
  char_count: number;
  chunk_count: number;
  created_at: string;
}

interface RawChunkJoinRow {
  id: string;
  item_id: string;
  chunk_index: number;
  content: string;
  start_offset: number;
  end_offset: number;
  embedding_model: string;
  embedding_dim: number;
  embedding: Uint8Array;
  item_title: string;
  source_type: SourceType;
  source_url: string | null;
  item_created_at: string;
}

const PREVIEW_MAX_CHARS = 220;

export function buildPreview(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= PREVIEW_MAX_CHARS) {
    return collapsed;
  }
  return `${collapsed.slice(0, PREVIEW_MAX_CHARS - 1).trimEnd()}…`;
}

function mapItemSummary(row: RawItemRow): ItemSummary {
  return {
    id: row.id,
    sourceType: row.source_type,
    title: row.title,
    sourceUrl: row.source_url,
    preview: buildPreview(row.raw_content),
    charCount: row.char_count,
    chunkCount: row.chunk_count,
    createdAt: row.created_at,
  };
}

function mapItemDetail(row: RawItemRow): ItemDetail {
  return {
    ...mapItemSummary(row),
    rawContent: row.raw_content,
    contentHash: row.content_hash,
  };
}

export class KnowledgeRepository {
  constructor(private readonly db: SqliteDatabase) {}

  saveItemWithChunks(item: NewItemRecord, chunks: NewChunkRecord[]): ItemSummary {
    return runInTransaction(this.db, () => {
      const insertItem = this.db.prepare(`
        INSERT INTO items (
          id, source_type, title, source_url, raw_content, content_hash, char_count, chunk_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insertItem.run(
        item.id,
        item.sourceType,
        item.title,
        item.sourceUrl,
        item.rawContent,
        item.contentHash,
        item.charCount,
        chunks.length,
        item.createdAt,
      );

      const insertChunk = this.db.prepare(`
        INSERT INTO chunks (
          id, item_id, chunk_index, content, start_offset, end_offset,
          embedding_model, embedding_dim, embedding, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const chunk of chunks) {
        insertChunk.run(
          chunk.id,
          item.id,
          chunk.chunkIndex,
          chunk.content,
          chunk.startOffset,
          chunk.endOffset,
          chunk.embeddingModel,
          chunk.embedding.length,
          encodeEmbedding(chunk.embedding),
          chunk.createdAt,
        );
      }

      return {
        id: item.id,
        sourceType: item.sourceType,
        title: item.title,
        sourceUrl: item.sourceUrl,
        preview: buildPreview(item.rawContent),
        charCount: item.charCount,
        chunkCount: chunks.length,
        createdAt: item.createdAt,
      };
    });
  }

  listItems(options: ListItemsOptions): { items: ItemSummary[]; total: number } {
    const whereClause = options.type ? 'WHERE source_type = ?' : '';
    const filterArgs = options.type ? [options.type] : [];

    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS count FROM items ${whereClause}`)
      .get(...filterArgs) as { count: number } | undefined;

    const rows = this.db
      .prepare(`
        SELECT id, source_type, title, source_url, raw_content, content_hash, char_count, chunk_count, created_at
        FROM items
        ${whereClause}
        ORDER BY created_at DESC, id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...filterArgs, options.limit, options.offset) as unknown as RawItemRow[];

    return {
      items: rows.map(mapItemSummary),
      total: Number(countRow?.count ?? 0),
    };
  }

  getItemById(id: string): ItemDetail | null {
    const row = this.db
      .prepare(`
        SELECT id, source_type, title, source_url, raw_content, content_hash, char_count, chunk_count, created_at
        FROM items
        WHERE id = ?
      `)
      .get(id) as unknown as RawItemRow | undefined;

    return row ? mapItemDetail(row) : null;
  }

  deleteItemById(id: string): boolean {
    const result = this.db.prepare('DELETE FROM items WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  getChunksForSearch(): StoredChunkWithMeta[] {
    const rows = this.db
      .prepare(`
        SELECT
          c.id,
          c.item_id,
          c.chunk_index,
          c.content,
          c.start_offset,
          c.end_offset,
          c.embedding_model,
          c.embedding_dim,
          c.embedding,
          i.title AS item_title,
          i.source_type,
          i.source_url,
          i.created_at AS item_created_at
        FROM chunks c
        INNER JOIN items i ON i.id = c.item_id
        ORDER BY i.created_at DESC, c.chunk_index ASC
      `)
      .all() as unknown as RawChunkJoinRow[];

    return rows.map((row) => ({
      id: row.id,
      itemId: row.item_id,
      chunkIndex: row.chunk_index,
      content: row.content,
      startOffset: row.start_offset,
      endOffset: row.end_offset,
      embeddingModel: row.embedding_model,
      embeddingDim: row.embedding_dim,
      embedding: decodeEmbedding(row.embedding),
      itemTitle: row.item_title,
      sourceType: row.source_type,
      sourceUrl: row.source_url,
      itemCreatedAt: row.item_created_at,
    }));
  }

  getStats(): InboxStats {
    const itemRow = this.db.prepare('SELECT COUNT(*) AS count FROM items').get() as
      | { count: number }
      | undefined;
    const chunkRow = this.db.prepare('SELECT COUNT(*) AS count FROM chunks').get() as
      | { count: number }
      | undefined;
    return {
      itemCount: Number(itemRow?.count ?? 0),
      chunkCount: Number(chunkRow?.count ?? 0),
    };
  }
}
