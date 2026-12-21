import { useCallback, useRef, useState } from 'react';
import { ApiError, queryKnowledge } from '../api/client.ts';
import type { QueryResponse } from '../types/api.ts';

export function useQuery() {
  const [question, setQuestion] = useState('');
  const [topK, setTopK] = useState(5);
  const [result, setResult] = useState<QueryResponse | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);

  const submit = useCallback(
    async (rawQuestion?: string) => {
      const trimmed = (rawQuestion ?? question).trim();
      if (!trimmed) {
        setError({ message: 'Enter a question to search your saved items.' });
        return;
      }

      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;

      setIsLoading(true);
      setError(null);
      try {
        const response = await queryKnowledge(trimmed, topK, controller.signal);
        if (!controller.signal.aborted) {
          setResult(response);
          setLastQuestion(trimmed);
        }
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        if (err instanceof ApiError) {
          setError({ message: err.message, requestId: err.requestId });
        } else {
          setError({
            message: err instanceof Error ? err.message : 'Failed to run query.',
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [question, topK],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    question,
    setQuestion,
    topK,
    setTopK,
    result,
    lastQuestion,
    isLoading,
    error,
    clearError,
    submit,
  };
}
