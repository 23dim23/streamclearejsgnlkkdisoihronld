export const API_CONFIG = {
  /**
   * URL реального бэкенда на FastAPI + yt-dlp.
   * Оставьте пустым "", чтобы использовать открытые тестовые MP4-потоки и реальные YouTube ID для SponsorBlock.
   * Пример: "https://api.yourdomain.com"
   */
  BACKEND_URL: '',

  /**
   * Режим предпросмотра на открытых MP4-потоках Google/Blender CDN.
   * По умолчанию true, если BACKEND_URL не задан.
   */
  get USE_MOCK_DATA(): boolean {
    return this.BACKEND_URL.trim().length === 0;
  },

  /**
   * Публичный endpoint SponsorBlock API.
   */
  SPONSORBLOCK_API: 'https://sponsor.ajay.app/api/skipSegments',
};
