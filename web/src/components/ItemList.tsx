import { useState } from 'react';
import { ExternalLink, Eye, FileText, Link2, Loader2, Trash2 } from 'lucide-react';
import type { ItemFilter } from '../hooks/useItems.ts';
import type { ItemSummary } from '../types/api.ts';
import { StatusBanner } from './StatusBanner.tsx';

export interface ItemListProps {
  items: ItemSummary[];
  total: number;
  filter: ItemFilter;
  isLoading: boolean;
  deletingId: string | null;
  error: { message: string; requestId?: string } | null;
  onFilterChange: (next: ItemFilter) => void;
  onViewItem: (id: string) => void;
  onDeleteItem: (id: string) => Promise<boolean>;
  onRetry: () => void;
}

const FILTERS: { id: ItemFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'note', label: 'Notes' },
  { id: 'url', label: 'URLs' },
];

function formatRelativeOrDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ItemList({
  items,
  total,
  filter,
  isLoading,
  deletingId,
  error,
  onFilterChange,
  onViewItem,
  onDeleteItem,
  onRetry,
}: ItemListProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <section className="panel-surface flex flex-col" aria-labelledby="items-heading">
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-baseline gap-2">
          <h2 id="items-heading" className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Saved items
          </h2>
          <span className="font-mono-meta text-xs" style={{ color: 'var(--text-muted)' }}>
            {total}
          </span>
        </div>

        <div className="inline-flex gap-1" role="group" aria-label="Filter saved items">
          {FILTERS.map((entry) => {
            const active = filter === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                aria-pressed={active}
                onClick={() => onFilterChange(entry.id)}
                className="interactive-control px-2.5 py-1 text-xs font-medium"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: active ? 'var(--bg-accent-soft)' : 'transparent',
                  color: active ? 'var(--text-accent)' : 'var(--text-secondary)',
                }}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <div className="p-4">
          <StatusBanner variant="error" message={error.message} requestId={error.requestId} />
          <button
            type="button"
            onClick={onRetry}
            className="interactive-control mt-2 px-3 py-1.5 text-xs font-medium"
            style={{
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
          >
            Retry
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 px-4 py-10 text-sm" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading saved items…
        </div>
      ) : null}

      {!isLoading && !error && items.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
            {filter === 'all' ? 'No saved items yet.' : `No saved ${filter}s yet.`}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            Add a plain-text note or fetch a webpage above to start asking questions.
          </p>
        </div>
      ) : null}

      {!isLoading && items.length > 0 ? (
        <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {items.map((item) => {
            const isDeleting = deletingId === item.id;
            const confirming = confirmDeleteId === item.id;
            const SourceIcon = item.sourceType === 'url' ? Link2 : FileText;

            return (
              <li
                key={item.id}
                className="px-4 py-3.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex shrink-0 items-center gap-1 px-1.5 py-0.5 text-xs font-medium"
                        style={{
                          backgroundColor: item.sourceType === 'url' ? 'var(--bg-accent-soft)' : 'var(--bg-subtle)',
                          color: item.sourceType === 'url' ? 'var(--text-accent)' : 'var(--text-secondary)',
                          borderRadius: 'var(--radius-sm)',
                        }}
                      >
                        <SourceIcon className="h-3 w-3" aria-hidden="true" />
                        {item.sourceType === 'url' ? 'URL' : 'Note'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onViewItem(item.id)}
                        className="truncate text-left text-sm font-medium hover:underline"
                        style={{ color: 'var(--text-primary)' }}
                        title={item.title}
                      >
                        {item.title}
                      </button>
                    </div>

                    {item.sourceUrl ? (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono-meta mt-1 inline-flex max-w-full items-center gap-1 truncate text-xs hover:underline"
                        style={{ color: 'var(--text-accent)' }}
                      >
                        <span className="truncate">{item.sourceUrl}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    ) : null}

                    <p
                      className="mt-1.5 line-clamp-2 text-xs leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {item.preview}
                    </p>

                    <div
                      className="font-mono-meta mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>{formatRelativeOrDate(item.createdAt)}</span>
                      <span>
                        {item.chunkCount} {item.chunkCount === 1 ? 'chunk' : 'chunks'}
                      </span>
                      <span>{item.charCount.toLocaleString()} chars</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={async () => {
                            await onDeleteItem(item.id);
                            setConfirmDeleteId(null);
                          }}
                          className="interactive-control px-2 py-1 text-xs font-medium disabled:opacity-60"
                          style={{
                            backgroundColor: 'var(--text-error)',
                            color: 'var(--text-on-accent)',
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          {isDeleting ? 'Deleting…' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="interactive-control px-2 py-1 text-xs font-medium"
                          style={{
                            color: 'var(--text-secondary)',
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onViewItem(item.id)}
                          aria-label={`View full content for ${item.title}`}
                          className="interactive-control rounded p-1.5 hover:bg-[var(--bg-subtle)]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="interactive-control rounded p-1.5 hover:bg-[var(--bg-error-soft)]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
