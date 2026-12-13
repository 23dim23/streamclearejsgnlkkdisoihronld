const CUSTOM_BACKEND_STORAGE_KEY = 'clearstream_custom_backend_url';

/**
 * Validates and normalizes a custom streaming backend URL.
 * Allows HTTPS URLs (e.g. Cloudflare Tunnel / VPS) or http://localhost / http://127.0.0.1 for local testing.
 * Returns "" for empty input, or null if invalid/unsafe.
 */
export function normalizeAndValidateBackendUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (host === 'localhost' || host === '127.0.0.1');

  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    return null;
  }

  if (!host) {
    return null;
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${cleanPath}`;
}

export function getCustomBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const stored = window.localStorage.getItem(CUSTOM_BACKEND_STORAGE_KEY) || '';
    const validated = normalizeAndValidateBackendUrl(stored);
    return validated || '';
  } catch {
    return '';
  }
}

export function setCustomBackendUrl(rawUrl: string): {
  ok: boolean;
  value: string;
  error?: string;
} {
  const normalized = normalizeAndValidateBackendUrl(rawUrl);
  if (normalized === null) {
    return {
      ok: false,
      value: getCustomBackendUrl(),
      error:
        'Укажите корректный HTTPS-адрес (например, https://....trycloudflare.com)',
    };
  }

  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(CUSTOM_BACKEND_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(CUSTOM_BACKEND_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }

  return { ok: true, value: normalized };
}

export function getBackendRequestHeaders(
  baseUrl: string
): Record<string, string> {
  if (baseUrl.toLowerCase().includes('pinggy')) {
    return { 'X-Pinggy-No-Screen': '1' };
  }
  return {};
}

export const API_CONFIG = {
  /**
   * Статический URL реального бэкенда на FastAPI + yt-dlp (если задан при сборке).
   */
  BACKEND_URL:
    (import.meta.env.VITE_BACKEND_URL as string | undefined)?.trim() || '',

  /**
   * Активный URL бэкенда: приоритет у адреса, сохранённого пользователем в Настройках
   * (удобно для тестирования через cloudflared на ПК без пересборки сайта).
   */
  get ACTIVE_BACKEND_URL(): string {
    return getCustomBackendUrl() || this.BACKEND_URL.trim();
  },

  /**
   * Режим предпросмотра без внешнего FastAPI + yt-dlp сервера.
   */
  get USE_MOCK_DATA(): boolean {
    return this.ACTIVE_BACKEND_URL.length === 0;
  },

  /**
   * Публичный endpoint SponsorBlock API.
   */
  SPONSORBLOCK_API: 'https://sponsor.ajay.app/api/skipSegments',
};
