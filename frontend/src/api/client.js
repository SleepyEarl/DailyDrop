const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1';
const API_ORIGIN = new URL(
  API_BASE,
  typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
).origin;

if (
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  API_ORIGIN !== window.location.origin
) {
  const apiPreconnect = document.createElement('link');
  apiPreconnect.rel = 'preconnect';
  apiPreconnect.href = API_ORIGIN;
  apiPreconnect.crossOrigin = 'anonymous';
  document.head.append(apiPreconnect);
}

let refreshPromise = null;

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = localStorage.getItem('dd_refresh_token');

      if (!refreshToken) {
        return null;
      }

      try {
        const response = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refreshToken }),
        });

        const result = await response.json().catch(() => ({}));

        if (!response.ok || result.success === false || !result.data) {
          throw new Error('Session expired');
        }

        const { token, refreshToken: newRefreshToken, user } = result.data;

        localStorage.setItem('dd_token', token);
        localStorage.setItem('dd_refresh_token', newRefreshToken);
        localStorage.setItem('dd_user', JSON.stringify(user));

        window.dispatchEvent(new Event('dd:auth-refreshed'));

        return token;
      } catch {
        localStorage.removeItem('dd_token');
        localStorage.removeItem('dd_refresh_token');
        localStorage.removeItem('dd_user');

        window.dispatchEvent(new Event('dd:auth-expired'));

        return null;
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

export async function apiRequest(
  path,
  { method = 'GET', body, token, headers = {} } = {}
) {
  const sendRequest = async (activeToken) => {
    const reqHeaders = {
      'Content-Type': 'application/json',
      ...headers,
    };

    if (activeToken) {
      reqHeaders.Authorization = `Bearer ${activeToken}`;
    }

    return fetch(`${API_BASE}${path}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  };

  let res = await sendRequest(token);

  const isAuthRoute = path.startsWith('/auth/');

  if (res.status === 401 && token && !isAuthRoute) {
    const newToken = await refreshAccessToken();

    if (newToken) {
      res = await sendRequest(newToken);
    }
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok || data.success === false) {
    const err = new Error(data?.error?.message || `Request failed (${res.status})`);
    err.code = data?.error?.code || 'API_ERROR';
    err.status = res.status;
    throw err;
  }

  return data;
}