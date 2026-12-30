const PROD_API_BASE = 'https://asuran-chit-fund-1.onrender.com';
const LEGACY_OHIO_API_BASE = 'https://asuran-chit-fund.onrender.com';

export function getApiBase(): string {
  const isLocalDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');

  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('cf_api_base');
    if (saved) {
      const normalized = saved.replace(/\/+$/, '');
      if (normalized === LEGACY_OHIO_API_BASE || !isLocalDev) {
        localStorage.removeItem('cf_api_base');
      } else {
        return normalized;
      }
    }
  }

  if (isLocalDev) {
    return '/api';
  }
  if (import.meta.env.VITE_API_BASE) {
    const envUrl = String(import.meta.env.VITE_API_BASE).replace(/\/+$/, '');
    if (envUrl !== LEGACY_OHIO_API_BASE) return envUrl;
  }
  return PROD_API_BASE;
}

export const API_BASE = getApiBase();

export function suggestNextCode(existingCodes: string[], defaultPrefix: string): string {
  let maxNum = 0;
  let bestPrefix = defaultPrefix;
  let padLen = 3;
  for (const raw of existingCodes) {
    const m = raw.trim().match(/^(.*?)(\d+)$/);
    if (!m) continue;
    const num = Number(m[2]);
    if (num >= maxNum) {
      maxNum = num;
      bestPrefix = m[1] || defaultPrefix;
      padLen = Math.max(padLen, m[2].length);
    }
  }
  return `${bestPrefix}${String(maxNum + 1).padStart(padLen, '0')}`;
}

export function formatINR(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(num)) return String(value);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

const GET_CACHE = new Map<string, { data: unknown; ts: number }>();
const CACHE_TTL_MS = 300_000; // 5 minutes; automatically cleared on any POST/PUT/PATCH/DELETE or manual Refresh

export function clearApiCache(): void {
  GET_CACHE.clear();
}

export function isTokenExpiredOrInvalid(token: string): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '='));
    const payload = JSON.parse(json);
    if (!payload || typeof payload.exp !== 'number') return true;
    return payload.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

function invalidateCacheForMutation(path: string): void {
  if (path.includes('/payments')) {
    for (const k of GET_CACHE.keys()) {
      if (k.includes('/payments') || k.includes('/reports/dashboard') || k.includes('/admin/funds')) {
        GET_CACHE.delete(k);
      }
    }
    return;
  }
  if (path.includes('/collection')) {
    for (const k of GET_CACHE.keys()) {
      if (k.includes('/collection')) {
        GET_CACHE.delete(k);
      }
    }
    return;
  }
  if (path.includes('/members')) {
    for (const k of GET_CACHE.keys()) {
      if (k.includes('/members') || k.includes('/reports/dashboard') || k.includes('/admin/funds')) {
        GET_CACHE.delete(k);
      }
    }
    return;
  }
  if (path.includes('/funds') || path.includes('/imports')) {
    for (const k of GET_CACHE.keys()) {
      if (k.includes('/funds') || k.includes('/imports') || k.includes('/reports/dashboard')) {
        GET_CACHE.delete(k);
      }
    }
    return;
  }
  GET_CACHE.clear();
}

export async function apiFetch<T>(
  path: string,
  token: string | null,
  init: RequestInit = {},
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const cacheKey = `${token ?? 'anon'}:${path}`;

  if (method !== 'GET') {
    invalidateCacheForMutation(path);
  } else {
    const cached = GET_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.data as T;
    }
  }

  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${getApiBase()}${path}`, { ...init, headers });
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login') && typeof window !== 'undefined') {
      localStorage.removeItem('cf_token');
      localStorage.removeItem('cf_user');
      GET_CACHE.clear();
      window.dispatchEvent(new CustomEvent('cf:unauthorized'));
    }
    let detail = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err?.detail) detail = typeof err.detail === 'string' ? err.detail : JSON.stringify(err.detail);
    } catch {
      // ignore non-json
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json()) as T;
  if (method === 'GET') {
    GET_CACHE.set(cacheKey, { data, ts: Date.now() });
  }
  return data;
}

export async function fetchPrivateImageUrl(docId: number, token: string): Promise<string> {
  const res = await fetch(`${getApiBase()}/admin/documents/${docId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Unable to load private source document.');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

