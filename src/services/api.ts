let activeToken: string | null = null;

export function setSessionToken(token: string | null): void {
  activeToken = token;
}

export function getSessionToken(): string | null {
  return activeToken;
}

function getTimeoutMs(url: string): number {
  if (
    url.includes('/api/exam/run-code') ||
    url.includes('/api/exam/submit-code') ||
    url.includes('/api/exam/submit') ||
    url.includes('/reevaluate')
  ) {
    return 55_000;
  }
  return 25_000;
}

function isTransientStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

function friendlyNetworkMessage(isTimeout: boolean): string {
  if (isTimeout) {
    return 'The server took too long to respond. Please wait a moment and retry — your saved work is safe.';
  }
  return 'Unable to reach the server right now. Check your connection; any pending exam changes remain queued locally and will retry automatically.';
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timeoutId);
      controller.abort();
    } else {
      options.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const canRetry = method === 'GET';
  const maxAttempts = canRetry ? 2 : 1;
  const timeoutMs = getTimeoutMs(url);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  let res: Response | null = null;
  let lastNetworkError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      res = await fetchWithTimeout(url, { ...options, headers }, timeoutMs);
      if (canRetry && attempt < maxAttempts && isTransientStatus(res.status)) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      break;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastNetworkError = new Error(friendlyNetworkMessage(isAbort)) as Error & {
        status?: number;
        payload?: unknown;
      };
      (lastNetworkError as Error & { status?: number }).status = 0;
      if (canRetry && attempt < maxAttempts && !isAbort) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      throw lastNetworkError;
    }
  }

  if (!res) {
    throw lastNetworkError || new Error(friendlyNetworkMessage(false));
  }

  let data: unknown = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = { error: isTransientStatus(res.status) ? friendlyNetworkMessage(false) : 'Invalid response from server.' };
    }
  } else {
    const text = await res.text();
    data = {
      message: isTransientStatus(res.status)
        ? 'Server temporarily unavailable. Your saved work is protected — please retry in a moment.'
        : text,
    };
  }

  if (!res.ok) {
    const errObj = data as { error?: string; message?: string; autoSubmitted?: boolean };
    const fallbackMessage = isTransientStatus(res.status)
      ? 'Server temporarily unavailable. Please retry in a moment — your work is safe.'
      : `Request failed (${res.status})`;
    const error = new Error(errObj?.error || errObj?.message || fallbackMessage) as Error & {
      status?: number;
      payload?: unknown;
    };
    error.status = res.status;
    error.payload = data;
    throw error;
  }

  return data as T;
}
