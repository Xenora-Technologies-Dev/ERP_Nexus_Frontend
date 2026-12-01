import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

/** Display document number as stored (e.g. 2026-08-0042) */
export function displayDocumentNumber(documentNumber: string): string {
  return documentNumber;
}

/** PDF filename: CustomerName_2026-08-0001.pdf */
export function pdfFilename(partyName: string, documentNumber: string): string {
  const sanitized = partyName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 50) || 'Party';
  return `${sanitized}_${displayDocumentNumber(documentNumber)}.pdf`;
}

export const getLogoUrl = (logoUrl?: string | null) => {
  if (!logoUrl || logoUrl === '/default-logo.png') return '/default-logo.png';
  if (logoUrl.startsWith('http')) return logoUrl;
  const base = import.meta.env.VITE_API_URL?.replace('/api', '') || '';
  return `${base}${logoUrl}`;
};

/** Error body returned by the API: { error, code?, details? }. */
export interface ApiErrorBody { error?: string; code?: string; details?: Record<string, unknown> }

export function apiError(err: unknown): ApiErrorBody & { status?: number } {
  const res = (err as { response?: { status?: number; data?: unknown } })?.response;
  const data = (res?.data && typeof res.data === 'object' ? res.data : {}) as ApiErrorBody;
  return { ...data, status: res?.status };
}

/** Message to show for a failed request, falling back to `fallback`. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  return apiError(err).error || fallback;
}

/**
 * Warnings the API raises with HTTP 409 that the user may override, and the
 * body flag to resend with. Policies are set in Accounts > Posting Settings.
 */
export const CONFIRMABLE_WARNINGS: Record<string, string> = {
  NEGATIVE_FUND_WARNING: 'confirmNegativeBalance',
  NEGATIVE_STOCK_WARNING: 'allowNegativeStock',
};

/**
 * POST that asks the user to confirm a 409 warning (negative cash/bank,
 * negative stock) and resends with the override flag when they agree.
 */
export async function postWithConfirm<T = unknown>(url: string, body: Record<string, unknown> = {}) {
  try {
    return await api.post<T>(url, body);
  } catch (err) {
    const e = apiError(err);
    const flag = e.status === 409 && e.code ? CONFIRMABLE_WARNINGS[e.code] : undefined;
    if (flag && window.confirm(`${e.error || 'Warning'}\n\nPost anyway?`)) {
      return api.post<T>(url, { ...body, [flag]: true });
    }
    throw err;
  }
}
