import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  deleteItem as apiDeleteItem,
  getHealth,
  ingestItem,
  listItems,
} from '../api/client.ts';
import type { HealthResponse, IngestPayload, ItemSummary, SourceType } from '../types/api.ts';

export type ItemFilter = 'all' | SourceType;

function toUserMessage(error: unknown): { message: string; requestId?: string } {
  if (error instanceof ApiError) {
    return { message: error.message, requestId: error.requestId };
  }
  if (error instanceof Error) {
    return { message: error.message };
  }
  return { message: 'Something went wrong.' };
}

export function useItems() {
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; requestId?: string } | null>(null);
  const [actionError, setActionError] = useState<{ message: string; requestId?: string } | null>(null);

  const refreshHealth = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await getHealth(signal);
      if (!signal?.aborted) {
        setHealth(result);
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setHealth(null);
    }
  }, []);

  const refreshItems = useCallback(
    async (activeFilter: ItemFilter = filter, signal?: AbortSignal) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await listItems(
          { type: activeFilter === 'all' ? undefined : activeFilter, limit: 100, offset: 0 },
          signal,
        );
        if (!signal?.aborted) {
          setItems(result.items);
          setTotal(result.total);
        }
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        setLoadError(toUserMessage(err));
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [filter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refreshHealth(controller.signal);
    void refreshItems(filter, controller.signal);
    return () => controller.abort();
  }, [filter, refreshHealth, refreshItems]);

  const ingest = useCallback(
    async (payload: IngestPayload): Promise<ItemSummary | null> => {
      setIsSubmitting(true);
      setActionError(null);
      try {
        const { item } = await ingestItem(payload);
        await Promise.all([refreshItems(filter), refreshHealth()]);
        return item;
      } catch (err) {
        setActionError(toUserMessage(err));
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [filter, refreshHealth, refreshItems],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      setDeletingId(id);
      setActionError(null);
      try {
        await apiDeleteItem(id);
        await Promise.all([refreshItems(filter), refreshHealth()]);
        return true;
      } catch (err) {
        setActionError(toUserMessage(err));
        return false;
      } finally {
        setDeletingId(null);
      }
    },
    [filter, refreshHealth, refreshItems],
  );

  const clearActionError = useCallback(() => setActionError(null), []);

  return {
    filter,
    setFilter,
    items,
    total,
    health,
    isLoading,
    isSubmitting,
    deletingId,
    loadError,
    actionError,
    clearActionError,
    ingest,
    remove,
    refresh: () => Promise.all([refreshItems(filter), refreshHealth()]),
  };
}
