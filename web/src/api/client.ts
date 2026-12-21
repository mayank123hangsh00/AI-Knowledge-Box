import type {
  ApiErrorPayload,
  HealthResponse,
  IngestPayload,
  IngestResponse,
  ItemDetail,
  ListItemsResponse,
  QueryResponse,
  SourceType,
} from '../types/api.ts';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch (err) {
    if (init?.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Could not reach the backend API. Make sure the server is running on port 3001.',
    );
  }

  const headerRequestId = response.headers.get('X-Request-Id') ?? undefined;

  if (!response.ok) {
    let payload: ApiErrorPayload | null = null;
    try {
      payload = (await response.json()) as ApiErrorPayload;
    } catch {
      // Non-JSON error body
    }

    throw new ApiError(
      response.status,
      payload?.error?.code ?? `HTTP_${response.status}`,
      payload?.error?.message ?? `Request failed with status ${response.status}.`,
      payload?.error?.requestId ?? headerRequestId,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/health', { signal });
}

export function listItems(
  params: { type?: SourceType; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<ListItemsResponse> {
  const search = new URLSearchParams();
  if (params.type) search.set('type', params.type);
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  const qs = search.toString();
  return requestJson<ListItemsResponse>(qs ? `/items?${qs}` : '/items', { signal });
}

export function getItemDetail(id: string, signal?: AbortSignal): Promise<{ item: ItemDetail }> {
  return requestJson<{ item: ItemDetail }>(`/items/${encodeURIComponent(id)}`, { signal });
}

export function ingestItem(payload: IngestPayload): Promise<IngestResponse> {
  return requestJson<IngestResponse>('/ingest', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteItem(id: string): Promise<void> {
  return requestJson<void>(`/items/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function queryKnowledge(
  question: string,
  topK?: number,
  signal?: AbortSignal,
): Promise<QueryResponse> {
  return requestJson<QueryResponse>('/query', {
    method: 'POST',
    body: JSON.stringify({ question, ...(topK ? { topK } : {}) }),
    signal,
  });
}
