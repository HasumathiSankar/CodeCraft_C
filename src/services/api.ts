let activeToken: string | null = null;

export function setSessionToken(token: string | null): void {
  activeToken = token;
}

export function getSessionToken(): string | null {
  return activeToken;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  let data: unknown = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    const text = await res.text();
    data = { message: text };
  }

  if (!res.ok) {
    const errObj = data as { error?: string; message?: string; autoSubmitted?: boolean };
    const error = new Error(errObj?.error || errObj?.message || `Request failed (${res.status})`) as Error & {
      status?: number;
      payload?: unknown;
    };
    error.status = res.status;
    error.payload = data;
    throw error;
  }

  return data as T;
}
