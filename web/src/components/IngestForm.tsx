import { useState, type FormEvent } from 'react';
import { FileText, Link2, Loader2, Plus } from 'lucide-react';
import type { IngestPayload, ItemSummary, SourceType } from '../types/api.ts';
import { StatusBanner } from './StatusBanner.tsx';

export interface IngestFormProps {
  isSubmitting: boolean;
  error: { message: string; requestId?: string } | null;
  onDismissError: () => void;
  onIngest: (payload: IngestPayload) => Promise<ItemSummary | null>;
}

const NOTE_MAX_CHARS = 50_000;

export function IngestForm({ isSubmitting, error, onDismissError, onIngest }: IngestFormProps) {
  const [mode, setMode] = useState<SourceType>('note');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleModeChange = (nextMode: SourceType) => {
    setMode(nextMode);
    setLocalError(null);
    setSavedNotice(null);
    onDismissError();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);
    setSavedNotice(null);

    const trimmedTitle = title.trim();
    if (mode === 'note') {
      const trimmedContent = content.trim();
      if (!trimmedContent) {
        setLocalError('Write a note before saving.');
        return;
      }
      if (trimmedContent.length > NOTE_MAX_CHARS) {
        setLocalError(`Note exceeds ${NOTE_MAX_CHARS.toLocaleString()} characters.`);
        return;
      }
      const saved = await onIngest({
        type: 'note',
        content: trimmedContent,
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
      });
      if (saved) {
        setTitle('');
        setContent('');
        setSavedNotice(`Saved "${saved.title}" (${saved.chunkCount} ${saved.chunkCount === 1 ? 'chunk' : 'chunks'}).`);
      }
      return;
    }

    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setLocalError('Enter an http:// or https:// URL.');
      return;
    }
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setLocalError('Only http:// and https:// URLs are supported.');
        return;
      }
    } catch {
      setLocalError('Please enter a valid URL starting with http:// or https://.');
      return;
    }

    const saved = await onIngest({
      type: 'url',
      url: trimmedUrl,
      ...(trimmedTitle ? { title: trimmedTitle } : {}),
    });
    if (saved) {
      setTitle('');
      setUrl('');
      setSavedNotice(`Fetched and saved "${saved.title}" (${saved.chunkCount} ${saved.chunkCount === 1 ? 'chunk' : 'chunks'}).`);
    }
  };

  return (
    <section className="panel-surface p-4" aria-labelledby="ingest-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="ingest-heading" className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
          Add to inbox
        </h2>
        <div
          role="tablist"
          aria-label="Content type"
          className="inline-flex p-0.5"
          style={{ backgroundColor: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'note'}
            onClick={() => handleModeChange('note')}
            className="interactive-control inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium"
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: mode === 'note' ? 'var(--bg-surface)' : 'transparent',
              color: mode === 'note' ? 'var(--text-primary)' : 'var(--text-secondary)',
              boxShadow: mode === 'note' ? '0 1px 2px rgba(17, 24, 39, 0.06)' : 'none',
            }}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Note
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'url'}
            onClick={() => handleModeChange('url')}
            className="interactive-control inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium"
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: mode === 'url' ? 'var(--bg-surface)' : 'transparent',
              color: mode === 'url' ? 'var(--text-primary)' : 'var(--text-secondary)',
              boxShadow: mode === 'url' ? '0 1px 2px rgba(17, 24, 39, 0.06)' : 'none',
            }}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            URL
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-3.5 space-y-3" noValidate>
        <div>
          <label
            htmlFor="ingest-title"
            className="mb-1 block text-xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            Title (optional)
          </label>
          <input
            id="ingest-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder={mode === 'note' ? 'Auto-generated from first line' : 'Auto-extracted from page title'}
            disabled={isSubmitting}
            className="interactive-control w-full px-3 py-2 text-sm disabled:opacity-60"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {mode === 'note' ? (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="ingest-content"
                className="text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Note text
              </label>
              <span className="font-mono-meta text-xs" style={{ color: 'var(--text-muted)' }}>
                {content.length.toLocaleString()} / {NOTE_MAX_CHARS.toLocaleString()}
              </span>
            </div>
            <textarea
              id="ingest-content"
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste meeting notes, snippets, ideas, or reference text…"
              disabled={isSubmitting}
              className="interactive-control w-full resize-y px-3 py-2 text-sm disabled:opacity-60"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        ) : (
          <div>
            <label
              htmlFor="ingest-url"
              className="mb-1 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Webpage URL
            </label>
            <input
              id="ingest-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/article"
              disabled={isSubmitting}
              className="interactive-control font-mono-meta w-full px-3 py-2 text-sm disabled:opacity-60"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
            />
            <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              Fetched server-side (HTML, plain text, or Markdown up to 2 MB). JS-only SPAs are rejected with a clear message.
            </p>
          </div>
        )}

        {localError ? (
          <StatusBanner variant="error" message={localError} onDismiss={() => setLocalError(null)} />
        ) : null}
        {!localError && error ? (
          <StatusBanner
            variant="error"
            message={error.message}
            requestId={error.requestId}
            onDismiss={onDismissError}
          />
        ) : null}
        {savedNotice ? (
          <StatusBanner variant="success" message={savedNotice} onDismiss={() => setSavedNotice(null)} />
        ) : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="interactive-control inline-flex w-full items-center justify-center gap-2 px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
          style={{
            backgroundColor: 'var(--text-accent)',
            color: 'var(--text-on-accent)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {mode === 'url' ? 'Fetching & indexing…' : 'Indexing note…'}
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {mode === 'url' ? 'Fetch & save URL' : 'Save note'}
            </>
          )}
        </button>
      </form>
    </section>
  );
}
