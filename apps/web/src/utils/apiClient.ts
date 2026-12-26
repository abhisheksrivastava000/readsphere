export type AuthTokens = { accessToken: string; refreshToken: string };

export function apiPath(path: string) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${import.meta.env.VITE_API_URL || ''}${path}`;
}

export async function responseError(response: Response) {
  const body = await response.json().catch(() => null) as { message?: string | string[] } | null;
  const message = body?.message;
  return Array.isArray(message) ? message.join(', ') : message || `Request failed (${response.status}).`;
}

export async function authenticatedFetch(path: string, init: RequestInit = {}) {
  const accessToken = window.sessionStorage.getItem('readsphere-access-token');
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  let response = await fetch(apiPath(path), { ...init, headers });
  if (response.status === 401) {
    const refreshToken = window.sessionStorage.getItem('readsphere-refresh-token');
    if (refreshToken) {
      const refreshed = await fetch(apiPath('/auth/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (refreshed.ok) {
        const tokens = await refreshed.json() as AuthTokens;
        window.sessionStorage.setItem('readsphere-access-token', tokens.accessToken);
        window.sessionStorage.setItem('readsphere-refresh-token', tokens.refreshToken);
        headers.set('Authorization', `Bearer ${tokens.accessToken}`);
        response = await fetch(apiPath(path), { ...init, headers });
      } else {
        window.sessionStorage.removeItem('readsphere-access-token');
        window.sessionStorage.removeItem('readsphere-refresh-token');
      }
    } else {
      window.sessionStorage.removeItem('readsphere-access-token');
    }
  }
  return response;
}

export async function apiUpload<T>(path: string, file: File, field = 'file'): Promise<T> {
  const form = new FormData();
  form.append(field, file);
  const response = await authenticatedFetch(path, { method: 'POST', body: form });
  if (!response.ok) throw new Error(await responseError(response));
  return response.json() as Promise<T>;
}

export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await authenticatedFetch(path, { ...init, headers });
  if (!response.ok) throw new Error(await responseError(response));
  const text = await response.text();
  if (!text) return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('The server returned an unexpected response. Check that the API is running.');
  }
}
