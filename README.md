# AI Knowledge Inbox

A minimal, production-style single-user web app that lets you save plain-text notes or webpage URLs, index them into SQLite with vector embeddings, and ask grounded questions with cited source snippets.

**Demo video:** [Watch the walkthrough](https://docs.google.com/videos/d/1HF6PYSS9H09ZYKRirYj3fUzTOqmKc9x-GyyL26S1l10/play?usp=sharing)

![AI Knowledge Inbox screenshot](docs/screenshot.png)

## Architecture

```text
React + Vite + Tailwind (web/)
          │
          │  /ingest  /items  /query  /health
          ▼
Express + TypeScript API (server/)
  ├── Middleware: requestId + pino structured logging, Zod validation, error envelope
  ├── Services:   SSRF-safe URL fetcher (cheerio), paragraph/sentence chunker,
  │               cosine retrieval, transactional ingestion, grounded RAG
  ├── Providers:  EmbeddingProvider (local Transformers.js or API) & LlmProvider (Groq / OpenAI-compatible)
  └── Storage:    SQLite via built-in node:sqlite (WAL mode, Float32Array BLOBs)
```

### Key directories
- `server/src/db/` — schema, WAL connection, transactional repository (`items` & `chunks`).
- `server/src/services/` — `urlFetcher`, `chunker`, `retrieval`, `ingestion`, `rag`.
- `server/src/providers/` — `EmbeddingProvider` / `LlmProvider` interfaces + local Transformers.js embeddings (`localEmbeddings.ts`) and Groq/OpenAI-compatible adapter (`openai.ts`).
- `server/src/routes/` — thin HTTP handlers (`POST /ingest`, `GET /items`, `GET /items/:id`, `DELETE /items/:id`, `POST /query`, `GET /health`).
- `server/src/middleware/` — request ID + structured request logging, Zod validation, uniform JSON error envelope.
- `web/src/` — React hooks (`useItems`, `useQuery`), typed API client, and clarity-first components (`IngestForm`, `ItemList`, `QueryPanel`, `AnswerView`, `ItemDetailModal`).

---

## Setup & Running Locally

**Prerequisites:** Node.js 22.5+ (tested on Node `v24.13.0`, required for built-in `node:sqlite`) and a Groq API key (free tier — or an OpenAI / OpenAI-compatible key). Embeddings run locally out of the box with no extra API key.

1. **Install dependencies:**
   ```bash
   npm run install:all
   ```

2. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   - Set `GROQ_API_KEY` for chat answers (`LLM_PROVIDER=groq`, `GROQ_CHAT_MODEL=openai/gpt-oss-120b`, `GROQ_BASE_URL=https://api.groq.com/openai/v1`).
   - Embeddings default to the **local Transformers.js model** (`EMBEDDING_PROVIDER=local`, `LOCAL_EMBEDDING_MODEL=Xenova/all-MiniLM-L6-v2` — 384-dim CPU model, ~23 MB downloaded once on first `/ingest` or `/query`, zero extra API key needed!).
   - To switch to an API embedding provider instead (Gemini, OpenAI, or Ollama), set `EMBEDDING_PROVIDER=openai` along with `EMBEDDING_API_KEY`, optional `EMBEDDING_BASE_URL`, and `EMBEDDING_MODEL` (e.g., `gemini-embedding-001` or `nomic-embed-text`).

   > Note: The server starts even if `GROQ_API_KEY` is missing so `/health` and `/items` remain usable; `/query` returns a clear `503 AI_NOT_CONFIGURED` error naming the missing variable.

3. **Start backend (`:3001`) and frontend (`:5173`):**
   ```bash
   npm run dev
   ```
   Vite proxies `/ingest`, `/items`, `/query`, and `/health` directly to `http://localhost:3001`.

4. **Run tests, typecheck, and production build:**
   ```bash
   npm test
   npm run typecheck
   npm run build
   ```

---

## API Reference

All responses include an `X-Request-Id` header matching structured server logs. All errors follow:

```json
{
  "error": {
    "code": "EMPTY_EXTRACTED_CONTENT",
    "message": "Could not extract enough readable text from this URL (it may require JavaScript rendering).",
    "requestId": "3f4b..."
  }
}
```

### `POST /ingest`
Ingest a plain-text note or fetch a webpage URL server-side.

```bash
# Note
curl -X POST http://localhost:3001/ingest \
  -H "Content-Type: application/json" \
  -d '{"type":"note","title":"Vector choice","content":"We store embeddings as Float32Array BLOBs in SQLite."}'

# URL
curl -X POST http://localhost:3001/ingest \
  -H "Content-Type: application/json" \
  -d '{"type":"url","url":"https://example.com"}'
```

Returns `201 Created` with `{ "item": { id, sourceType, title, sourceUrl, preview, charCount, chunkCount, createdAt } }`.
Errors: `400` validation/SSRF block, `413` oversized page (>2 MB), `422` unsupported MIME type or empty extracted text, `502`/`504` upstream fetch or AI error/timeout, `503` missing API key.

### `GET /items`
List saved items newest-first with optional filtering and pagination: `?type=note|url&limit=50&offset=0`.

Returns `200 OK` with `{ items, total, limit, offset }`.

### `GET /items/:id` and `DELETE /items/:id`
Convenience endpoints to inspect full saved text (including `contentHash`) or delete an item and its cascading chunks (`204 No Content`).

### `POST /query`
Run semantic retrieval + grounded RAG over saved chunks.

```bash
curl -X POST http://localhost:3001/query \
  -H "Content-Type: application/json" \
  -d '{"question":"How are embeddings stored?","topK":5}'
```

Returns `200 OK` with `{ answer, sources[], meta }`. Each source includes `citation` (`[1]`, `[2]`, … matching inline references in `answer`), `score`, `snippet`, `title`, `sourceType`, `sourceUrl`, and `itemId`. `meta.latencyMs` breaks down `embed`, `retrieve`, `generate`, and `total`.

Notable behaviors:
- Empty inbox short-circuits with `sources: []` (zero LLM tokens spent).
- If no chunks clear `RAG_MIN_SIMILARITY`, returns an honest abstention without calling the LLM.
- If stored chunks use a different embedding model/dimension than the active one, surfaces `409 EMBEDDING_MODEL_MISMATCH` rather than computing meaningless cosine scores.

### `GET /health`
Returns DB status, item/chunk counts, `aiConfigured`, and active models.

---

## Design Decisions & Tradeoffs

### 1. Chunking Strategy Rationale
- **Chosen:** Paragraph- and sentence-aware sliding window (`CHUNK_MAX_CHARS=1200`, `CHUNK_OVERLAP_CHARS=200`). Paragraphs are packed together up to the limit; oversized paragraphs split on sentence boundaries; oversized sentences split on word boundaries; trailing complete units up to `overlapChars` carry into the next chunk.
- **Why:** Naive fixed-character slicing breaks words and sentences mid-thought, hurting embedding quality and producing awkward citations. Carrying complete trailing units preserves cross-boundary facts while keeping chunks small enough (~300 tokens) for focused retrieval and clean snippets.
- **Tradeoff:** Heavier regex/structure-aware parsing isn't used (e.g., Markdown heading hierarchy, HTML table preservation, or semantic breakpoint detection). Code blocks and multi-column tables could still split awkwardly.

### 2. Vector Store Choice
- **Chosen:** Built-in SQLite (`node:sqlite`, WAL mode) storing `Float32Array` embeddings as packed `BLOB`s (`4 bytes × dim` — ~1.5 KB per 384-dim `Xenova/all-MiniLM-L6-v2` chunk, or ~6 KB for 1536-dim API models), searched with exact in-process cosine similarity.
- **Why:** Zero external infrastructure, zero native C++ addon builds on Windows, survives restarts, keeps items + chunks + vectors transactionally consistent (`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`), and yields exact recall for single-user corpora (thousands to low tens of thousands of chunks scan in milliseconds).
- **Tradeoffs:**
  - `node:sqlite` prints a Node `ExperimentalWarning` (swap to `better-sqlite3` for a battle-tested sync addon if desired).
  - Brute-force scan is $O(N \cdot d)$ in CPU and loads all embeddings into RAM on each query.
  - Note on duplicates: `content_hash` (SHA-256) is stored on every item, while duplicate saves are allowed intentionally to keep single-user note-taking frictionless.

### 3. What Breaks at Scale
1. **Synchronous ingestion blocks HTTP:** Fetching a slow URL + chunking + embedding can hold a request open for several seconds; bulk imports or flaky providers will pile up connections.
2. **Full-table vector scan & memory:** Once chunk counts grow into the hundreds of thousands, reading every BLOB per query into Node memory becomes a latency and GC bottleneck.
3. **SQLite single-writer lock:** Concurrent multi-user writes serialize and contend on WAL locks.
4. **Static HTML extraction:** JS-rendered SPAs, paywalled pages, PDFs, and aggressive bot protections fail static `fetch` + `cheerio`.
5. **Retrieval recall limitations:** Pure dense vector similarity misses exact identifiers, acronyms, error codes, and rare proper nouns.
6. **Stale/duplicate content & AI spend:** No URL re-crawling/ETags, no prompt caching, no per-user quotas or rate limits.

### 4. Production Changes
- **Async ingestion pipeline:** Queue URL fetch + chunk + embed jobs (e.g., BullMQ/SQS) and track `status` (`pending` → `ready` / `failed`) on `items`.
- **Dedicated vector index:** Move to Postgres + `pgvector` (HNSW index) or Qdrant/Turbopuffer with tenant-scoped metadata filtering.
- **Hybrid retrieval + reranking:** Combine BM25/FTS5 lexical search with dense vectors via Reciprocal Rank Fusion (RRF), plus a cross-encoder reranker.
- **Robust document extraction:** Add Mozilla Readability, optional headless browser fallback (Playwright), PDF parsing, ETag/Last-Modified refresh, and idempotency keys / URL deduplication.
- **Security & ops:** Authentication & per-tenant isolation, outbound proxy/egress allowlist for SSRF defense-in-depth (protecting against DNS rebinding between lookup and connect), rate limiting, circuit breakers, OpenTelemetry traces, and a golden RAG evaluation set measuring faithfulness and recall@K.
