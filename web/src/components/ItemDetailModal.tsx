import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, X } from 'lucide-react';
import { ApiError, getItemDetail } from '../api/client.ts';
import type { ItemDetail } from '../types/api.ts';
import { StatusBanner } from './StatusBanner.tsx';

export interface ItemDetailModalProps {
  itemId: string | null;
  onClose: () => void;
}

export function ItemDetailModal({ itemId, onClose }: ItemDetailModalProps) {
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);

  useEffect(() => {
    if (!itemId) {
      setItem(null);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    getItemDetail(itemId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setItem(res.item);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        if (err instanceof ApiError) {
          setError({ message: err.message, requestId: err.requestId });
        } else {
          setError({ message: 'Could not load item details.' });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [itemId]);

  useEffect(() => {
    if (!itemId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [itemId, onClose]);

  if (!itemId) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(17, 24, 39, 0.45)' }}
      onClick={onClose}
    >
      <div
        className="panel-surface flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-start justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <h2
              id="item-modal-title"
              className="break-words text-base font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {item?.title ?? 'Saved item'}
            </h2>
            {item?.sourceUrl ? (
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
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close item details"
            className="interactive-control rounded p-1 hover:bg-[var(--bg-subtle)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading item…
            </div>
          ) : null}

          {error ? (
            <StatusBanner variant="error" message={error.message} requestId={error.requestId} />
          ) : null}

          {!isLoading && item ? (
            <>
              <div
                className="font-mono-meta mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>Type: {item.sourceType}</span>
                <span>{item.chunkCount} chunks</span>
                <span>{item.charCount.toLocaleString()} chars</span>
                <span>SHA-256: {item.contentHash.slice(0, 12)}…</span>
              </div>
              <pre
                className="whitespace-pre-wrap break-words text-sm leading-relaxed"
                style={{ fontFamily: 'var(--font-sans)', color: 'var(--text-primary)' }}
              >
                {item.rawContent}
              </pre>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
