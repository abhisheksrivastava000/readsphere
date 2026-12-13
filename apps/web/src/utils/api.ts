// Simple API wrapper that automatically refreshes access token on 401
export async function apiRequest(path: string, options: RequestInit = {}) {
  const token = localStorage.getItem('accessToken');
  const headers: HeadersInit = {
    ...(options.headers || {}),
    Authorization: token ? `Bearer ${token}` : '',
    'Content-Type': 'application/json',
  };

  const response = await fetch(`${import.meta.env.VITE_API_URL || ''}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    // Try to refresh token
    const refreshToken = localStorage.getItem('refreshToken');
    if (refreshToken) {
      const refreshRes = await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (refreshRes.ok) {
        const { accessToken, refreshToken: newRefresh } = await refreshRes.json();
        localStorage.setItem('accessToken', accessToken);
        localStorage.setItem('refreshToken', newRefresh);
        // Retry original request with new token
        const retryHeaders: HeadersInit = {
          ...(options.headers || {}),
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        };
        return fetch(`${import.meta.env.VITE_API_URL || ''}${path}`, {
          ...options,
          headers: retryHeaders,
        });
      }
    }
    // If refresh failed, clear tokens and redirect to login
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    window.location.href = '/login';
    return Promise.reject(new Error('Unauthorized'));
  }

  return response;
}

// Simple logout helper
export async function logout() {
  const refreshToken = localStorage.getItem('refreshToken');
  if (refreshToken) {
    await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
  }
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
  // navigate to login page
  window.location.href = '/login';
}
