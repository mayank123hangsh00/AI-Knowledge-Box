import { useState, type ReactNode } from 'react';
import { ExternalLink, FileText, Link2, Loader2 } from 'lucide-react';
import type { QueryResponse } from '../types/api.ts';

export interface AnswerViewProps {
  result: QueryResponse | null;
  lastQuestion: string | null;
  isLoading: boolean;
  onViewItem: (id: string) => void;
}

function renderInlineWithCitations(
  text: string,
  validCitations: Set<number>,
  onSelectCitation: (citation: number) => void,
  keyPrefix: string,
): ReactNode[] {
  const parts = text.split(/(\[\d+\]|【\d+】)/g);
  return parts.map((part, index) => {
    const match = part.match(/^(?:\[|【)(\d+)(?:\]|】)$/);
    if (!match?.[1]) {
      return <span key={`${keyPrefix}-${index}`}>{part}</span>;
    }
    const num = Number(match[1]);
    if (!validCitations.has(num)) {
      return <span key={`${keyPrefix}-${index}`}>{part}</span>;
    }
    return (
      <button
        key={`${keyPrefix}-${index}`}
        type="button"
        onClick={() => onSelectCitation(num)}
        className="interactive-control font-mono-meta mx-0.5 inline-flex items-center px-1.5 py-0.25 text-xs font-medium align-baseline"
        style={{
          backgroundColor: 'var(--bg-accent-soft)',
          color: 'var(--text-accent)',
          border: '1px solid rgba(29, 78, 216, 0.25)',
          borderRadius: '4px',
        }}
        title={`Jump to source [${num}]`}
      >
        [{num}]
      </button>
    );
  });
}

function renderFormattedLine(
  line: string,
  validCitations: Set<number>,
  onSelectCitation: (citation: number) => void,
  keyPrefix: string,
): ReactNode[] {
  const segments = line.split(/(\*\*[^*]+\*\*)/g);
  return segments.flatMap((segment, index) => {
    const boldMatch = segment.match(/^\*\*([^*]+)\*\*$/);
    if (boldMatch?.[1]) {
      return (
        <strong key={`${keyPrefix}-b-${index}`} className="font-semibold">
          {renderInlineWithCitations(boldMatch[1], validCitations, onSelectCitation, `${keyPrefix}-b-${index}`)}
        </strong>
      );
    }
    return renderInlineWithCitations(segment, validCitations, onSelectCitation, `${keyPrefix}-t-${index}`);
  });
}

function renderAnswerBlocks(
  answer: string,
  validCitations: Set<number>,
  onSelectCitation: (citation: number) => void,
): ReactNode[] {
  const lines = answer.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (!trimmed) {
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc space-y-1.5 pl-5">
          {items.map((item, idx) => (
            <li key={idx} className="break-words">
              {renderFormattedLine(item, validCitations, onSelectCitation, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal space-y-1.5 pl-5">
          {items.map((item, idx) => (
            <li key={idx} className="break-words">
              {renderFormattedLine(item, validCitations, onSelectCitation, `ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const candidate = (lines[i] ?? '').trim();
      if (!candidate || /^[-*]\s+/.test(candidate) || /^\d+\.\s+/.test(candidate)) break;
      paraLines.push(candidate);
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="whitespace-pre-wrap break-words">
        {renderFormattedLine(paraLines.join('\n'), validCitations, onSelectCitation, `p-${i}`)}
      </p>,
    );
  }

  return blocks;
}

export function AnswerView({ result, lastQuestion, isLoading, onViewItem }: AnswerViewProps) {
  const [highlightedCitation, setHighlightedCitation] = useState<number | null>(null);

  const handleSelectCitation = (citation: number) => {
    setHighlightedCitation(citation);
    const el = document.getElementById(`rag-source-${citation}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  if (isLoading) {
    return (
      <section className="panel-surface flex items-center justify-center gap-2.5 px-6 py-14 text-sm" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Retrieving matching chunks and generating a cited answer…
      </section>
    );
  }

  if (!result) {
    return (
      <section className="panel-surface px-6 py-14 text-center">
        <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
          Ask anything about your saved notes and articles.
        </p>
        <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
          Matching source excerpts and similarity scores will appear alongside each answer.
        </p>
      </section>
    );
  }

  const validCitations = new Set(result.sources.map((s) => s.citation));

  return (
    <section className="panel-surface flex flex-col" aria-live="polite">
      <div className="p-4 sm:p-5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
        {lastQuestion ? (
          <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Question: <span style={{ color: 'var(--text-secondary)' }}>{lastQuestion}</span>
          </p>
        ) : null}

        <div className="space-y-3 text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {renderAnswerBlocks(result.answer, validCitations, handleSelectCitation)}
        </div>

        <div
          className="font-mono-meta mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>Model: {result.meta.model}</span>
          <span>
            Retrieved {result.meta.retrievedChunks} of {result.meta.totalChunksSearched} chunks
          </span>
          <span>
            Embed {result.meta.latencyMs.embed}ms / Search {result.meta.latencyMs.retrieve}ms / LLM{' '}
            {result.meta.latencyMs.generate}ms (Total {result.meta.latencyMs.total}ms)
          </span>
        </div>

        {result.meta.skippedIncompatibleChunks > 0 ? (
          <p className="mt-2 text-xs" style={{ color: 'var(--text-warn)' }}>
            Note: {result.meta.skippedIncompatibleChunks} chunk(s) used a different embedding model and were skipped.
          </p>
        ) : null}
      </div>

      <div className="p-4 sm:p-5">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Sources
          </h3>
          <span className="font-mono-meta text-xs" style={{ color: 'var(--text-muted)' }}>
            {result.sources.length} {result.sources.length === 1 ? 'excerpt' : 'excerpts'}
          </span>
        </div>

        {result.sources.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            No saved chunks exceeded the similarity threshold for this question.
          </p>
        ) : (
          <ol className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {result.sources.map((source) => {
              const highlighted = highlightedCitation === source.citation;
              const SourceIcon = source.sourceType === 'url' ? Link2 : FileText;
              const scorePercent = Math.round(Math.max(0, Math.min(1, source.score)) * 100);

              return (
                <li
                  key={source.chunkId}
                  id={`rag-source-${source.citation}`}
                  className="py-3.5 first:pt-1 last:pb-1"
                  style={{
                    backgroundColor: highlighted ? 'var(--bg-accent-soft)' : 'transparent',
                    marginInline: highlighted ? '-8px' : undefined,
                    paddingInline: highlighted ? '8px' : undefined,
                    borderRadius: highlighted ? 'var(--radius-sm)' : undefined,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="font-mono-meta inline-flex shrink-0 items-center px-1.5 py-0.5 text-xs font-medium"
                        style={{
                          backgroundColor: 'var(--bg-accent-soft)',
                          color: 'var(--text-accent)',
                          borderRadius: '4px',
                        }}
                      >
                        [{source.citation}]
                      </span>
                      <button
                        type="button"
                        onClick={() => onViewItem(source.itemId)}
                        className="truncate text-left text-sm font-medium hover:underline"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {source.title}
                      </button>
                      <span
                        className="inline-flex shrink-0 items-center gap-1 px-1.5 py-0.5 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-secondary)',
                          borderRadius: '4px',
                        }}
                      >
                        <SourceIcon className="h-3 w-3" aria-hidden="true" />
                        {source.sourceType === 'url' ? 'URL' : 'Note'}
                      </span>
                    </div>

                    <span className="font-mono-meta shrink-0 text-xs" style={{ color: 'var(--text-muted)' }}>
                      Match {scorePercent}% ({source.score.toFixed(3)})
                    </span>
                  </div>

                  {source.sourceUrl ? (
                    <a
                      href={source.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono-meta mt-1 inline-flex max-w-full items-center gap-1 truncate text-xs hover:underline"
                      style={{ color: 'var(--text-accent)' }}
                    >
                      <span className="truncate">{source.sourceUrl}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                  ) : null}

                  <blockquote
                    className="mt-2 pl-3 text-xs leading-relaxed whitespace-pre-wrap break-words"
                    style={{
                      borderLeft: '2px solid var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {source.snippet}
                  </blockquote>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
