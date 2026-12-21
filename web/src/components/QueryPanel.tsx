import type { FormEvent, KeyboardEvent } from 'react';
import { Loader2, Search } from 'lucide-react';
import { StatusBanner } from './StatusBanner.tsx';

export interface QueryPanelProps {
  question: string;
  topK: number;
  isLoading: boolean;
  hasItems: boolean;
  error: { message: string; requestId?: string } | null;
  onQuestionChange: (value: string) => void;
  onTopKChange: (value: number) => void;
  onSubmit: () => void;
  onDismissError: () => void;
}

export function QueryPanel({
  question,
  topK,
  isLoading,
  hasItems,
  error,
  onQuestionChange,
  onTopKChange,
  onSubmit,
  onDismissError,
}: QueryPanelProps) {
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      onSubmit();
    }
  };

  return (
    <section className="panel-surface p-4" aria-labelledby="ask-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ask-heading" className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
          Ask your knowledge
        </h2>

        <label className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span>Top chunks</span>
          <select
            value={topK}
            onChange={(e) => onTopKChange(Number(e.target.value))}
            disabled={isLoading}
            className="interactive-control font-mono-meta px-2 py-1 text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
          >
            {[3, 5, 8, 10].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>

      <form onSubmit={handleFormSubmit} className="mt-3 space-y-3" noValidate>
        <div>
          <label htmlFor="query-input" className="sr-only">
            Question
          </label>
          <textarea
            id="query-input"
            rows={3}
            value={question}
            onChange={(e) => onQuestionChange(e.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={2000}
            placeholder={
              hasItems
                ? 'Ask a question over your saved notes and URLs… (Ctrl+Enter to submit)'
                : 'Save a note or URL in the inbox first, then ask a question here…'
            }
            disabled={isLoading}
            className="interactive-control w-full resize-y px-3 py-2 text-sm disabled:opacity-60"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {error ? (
          <StatusBanner
            variant="error"
            message={error.message}
            requestId={error.requestId}
            onDismiss={onDismissError}
          />
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Answers are grounded strictly in retrieved snippets with citations.
          </span>
          <button
            type="submit"
            disabled={isLoading || !question.trim()}
            className="interactive-control inline-flex items-center gap-2 px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
            style={{
              backgroundColor: 'var(--text-accent)',
              color: 'var(--text-on-accent)',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Searching…
              </>
            ) : (
              <>
                <Search className="h-4 w-4" aria-hidden="true" />
                Ask question
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
