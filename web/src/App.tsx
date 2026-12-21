import { useState } from 'react';
import { BookMarked } from 'lucide-react';
import { AnswerView } from './components/AnswerView.tsx';
import { IngestForm } from './components/IngestForm.tsx';
import { ItemDetailModal } from './components/ItemDetailModal.tsx';
import { ItemList } from './components/ItemList.tsx';
import { QueryPanel } from './components/QueryPanel.tsx';
import { StatusBanner } from './components/StatusBanner.tsx';
import { useItems } from './hooks/useItems.ts';
import { useQuery } from './hooks/useQuery.ts';

export function App() {
  const inbox = useItems();
  const rag = useQuery();
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  const itemCount = inbox.health?.itemCount ?? inbox.total;
  const chunkCount = inbox.health?.chunkCount ?? null;

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-page)' }}>
      <header
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center"
              style={{
                backgroundColor: 'var(--bg-accent-soft)',
                color: 'var(--text-accent)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <BookMarked className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>
                AI Knowledge Inbox
              </h1>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Save notes or URLs, then ask cited questions over them
              </p>
            </div>
          </div>

          <div className="font-mono-meta flex flex-wrap items-center gap-2 text-xs">
            <span
              className="px-2 py-1"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-secondary)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              {itemCount} {itemCount === 1 ? 'item' : 'items'}
              {chunkCount !== null ? ` / ${chunkCount} ${chunkCount === 1 ? 'chunk' : 'chunks'}` : ''}
            </span>
            {inbox.health ? (
              <span
                className="px-2 py-1"
                style={{
                  backgroundColor: inbox.health.aiConfigured ? 'var(--bg-ok-soft)' : 'var(--bg-warn-soft)',
                  color: inbox.health.aiConfigured ? 'var(--text-ok)' : 'var(--text-warn)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {inbox.health.aiConfigured
                  ? inbox.health.llmModel
                  : inbox.health.llmConfigured && !inbox.health.embeddingConfigured
                    ? 'Embedding key missing'
                    : 'API key missing'}
              </span>
            ) : (
              <span
                className="px-2 py-1"
                style={{
                  backgroundColor: 'var(--bg-error-soft)',
                  color: 'var(--text-error)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                API offline
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6">
        {inbox.health && !inbox.health.aiConfigured ? (
          <div className="mb-4">
            <StatusBanner
              variant="warning"
              message={
                inbox.health.llmConfigured && !inbox.health.embeddingConfigured
                  ? `LLM (${inbox.health.llmModel}) is ready, but EMBEDDING_API_KEY is not set. Groq does not offer an embeddings endpoint — set EMBEDDING_API_KEY (Gemini, OpenAI, or Ollama) in .env to ingest and query.`
                  : !inbox.health.llmConfigured && inbox.health.embeddingConfigured
                    ? 'Embeddings are ready, but GROQ_API_KEY (or OPENAI_API_KEY) is not set in .env for answer generation.'
                    : 'GROQ_API_KEY and EMBEDDING_API_KEY are not configured on the server. Viewing existing items works, but saving new items or asking questions requires keys in .env.'
              }
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            <IngestForm
              isSubmitting={inbox.isSubmitting}
              error={inbox.actionError}
              onDismissError={inbox.clearActionError}
              onIngest={inbox.ingest}
            />
            <ItemList
              items={inbox.items}
              total={inbox.total}
              filter={inbox.filter}
              isLoading={inbox.isLoading}
              deletingId={inbox.deletingId}
              error={inbox.loadError}
              onFilterChange={inbox.setFilter}
              onViewItem={setActiveItemId}
              onDeleteItem={inbox.remove}
              onRetry={() => void inbox.refresh()}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <QueryPanel
              question={rag.question}
              topK={rag.topK}
              isLoading={rag.isLoading}
              hasItems={itemCount > 0}
              error={rag.error}
              onQuestionChange={rag.setQuestion}
              onTopKChange={rag.setTopK}
              onSubmit={() => void rag.submit()}
              onDismissError={rag.clearError}
            />
            <AnswerView
              result={rag.result}
              lastQuestion={rag.lastQuestion}
              isLoading={rag.isLoading}
              onViewItem={setActiveItemId}
            />
          </div>
        </div>
      </main>

      <ItemDetailModal itemId={activeItemId} onClose={() => setActiveItemId(null)} />
    </div>
  );
}
