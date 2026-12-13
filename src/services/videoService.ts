import { API_CONFIG, getBackendRequestHeaders } from '../config/api';
import { DEMO_VIDEOS } from '../data/mockVideos';
import { SponsorCategory, SponsorSegment, VideoItem } from '../types/app';

const SUPPORTED_CATEGORIES: SponsorCategory[] = [
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'outro',
];

const PIPED_PUBLIC_APIS = [
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
];

const INVIDIOUS_PUBLIC_APIS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
];

export const FALLBACK_OPEN_STREAMS = [
  {
    streamUrl: 'https://media.w3.org/2010/05/bunny/movie.mp4',
    duration: 60,
    thumbnail: '/src/assets/images/thumb_nature_cinema_1797095910155.jpg',
  },
  {
    streamUrl: 'https://media.w3.org/2010/05/video/movie_300.mp4',
    duration: 300,
    thumbnail: '/src/assets/images/thumb_tech_chips_1797095910864.jpg',
  },
  {
    streamUrl: 'https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4',
    duration: 52,
    thumbnail: '/src/assets/images/thumb_scifi_station_1797095911647.jpg',
  },
  {
    streamUrl: 'https://vjs.zencdn.net/v/oceans.mp4',
    duration: 46,
    thumbnail: '/src/assets/images/thumb_nature_cinema_1797095910155.jpg',
  },
];

export function pickFallbackStream(videoId: string) {
  const idx =
    Math.abs((videoId.charCodeAt(0) || 0) + (videoId.charCodeAt(1) || 0)) %
    FALLBACK_OPEN_STREAMS.length;
  return FALLBACK_OPEN_STREAMS[idx];
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }

      const segments = url.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        ['shorts', 'embed', 'live', 'v'].includes(segments[0]) &&
        /^[a-zA-Z0-9_-]{11}$/.test(segments[1])
      ) {
        return segments[1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

export interface SearchVideosResponse {
  videos: VideoItem[];
  source: 'backend' | 'edge' | 'public-api' | 'local';
}

export async function searchYouTubeVideos(
  queryText: string
): Promise<SearchVideosResponse> {
  const q = queryText.trim();
  if (!q) {
    return { videos: DEMO_VIDEOS, source: 'local' };
  }

  // 1. Custom FastAPI + yt-dlp backend if configured
  if (!API_CONFIG.USE_MOCK_DATA && API_CONFIG.ACTIVE_BACKEND_URL) {
    try {
      const base = API_CONFIG.ACTIVE_BACKEND_URL.replace(/\/$/, '');
      const res = await fetch(`${base}/api/search?q=${encodeURIComponent(q)}`, {
        headers: getBackendRequestHeaders(base),
      });
      if (res.ok) {
        const data = await res.json();
        const rawItems = Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : [];
        if (rawItems.length > 0) {
          return {
            source: 'backend',
            videos: rawItems.map((item: Record<string, unknown>) => ({
              videoId: String(item.videoId || ''),
              title: String(item.title || 'Видео YouTube'),
              channelId: String(item.channelId || `UC_${item.videoId}`),
              channelName: String(item.channelName || 'YouTube Канал'),
              channelAvatar: String(item.channelName || 'YT').slice(0, 2).toUpperCase(),
              channelAccent: '#3B82F6',
              views: String(item.views || 'YouTube'),
              publishedAt: String(item.publishedAt || 'YouTube'),
              duration: Number(item.duration) || 360,
              thumbnail: String(item.thumbnail || ''),
              streamUrl: String(item.streamUrl || ''),
              category: 'Технологии',
              description: String(item.description || 'Загружено через FastAPI + yt-dlp.'),
            })),
          };
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. Cloudflare Pages Edge Function (/api/search)
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const edgeRes = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (edgeRes.ok) {
      const contentType = edgeRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await edgeRes.json()) as {
          items?: Array<{
            videoId: string;
            title: string;
            channelId: string;
            channelName: string;
            views: string;
            publishedAt: string;
            duration: number;
            thumbnail: string;
          }>;
        };
        if (Array.isArray(data.items) && data.items.length > 0) {
          return {
            source: 'edge',
            videos: data.items.map((item) => ({
              videoId: item.videoId,
              title: item.title,
              channelId: item.channelId,
              channelName: item.channelName,
              channelAvatar: item.channelName.slice(0, 2).toUpperCase() || 'YT',
              channelAccent: '#3B82F6',
              views: item.views,
              publishedAt: item.publishedAt,
              duration: item.duration || 360,
              thumbnail: item.thumbnail,
              streamUrl: '',
              category: 'Технологии',
              description: `Видео YouTube (${item.videoId}). Сегменты SponsorBlock загружаются автоматически.`,
            })),
          };
        }
      }
    }
  } catch {
    // Not running on Cloudflare Pages Functions yet; fall through to public CORS APIs
  }

  // 3. Public Piped CORS search APIs
  for (const instance of PIPED_PUBLIC_APIS) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      const res = await fetch(
        `${instance}/search?q=${encodeURIComponent(q)}&filter=videos`,
        { signal: controller.signal }
      );
      window.clearTimeout(timer);

      if (!res.ok) continue;
      const data = (await res.json()) as {
        items?: Array<{
          url?: string;
          type?: string;
          title?: string;
          thumbnail?: string;
          uploaderName?: string;
          uploaderUrl?: string;
          uploadedDate?: string;
          duration?: number;
          views?: number;
        }>;
      };

      const videoItems = (data.items || [])
        .filter((it) => it.url && (it.type === 'stream' || !it.type))
        .slice(0, 15)
        .map((it) => {
          const vid = extractYouTubeVideoId(
            it.url?.includes('watch') ? `https://youtube.com${it.url}` : it.url || ''
          ) || (it.url || '').replace('/watch?v=', '').slice(0, 11);
          const channelName = it.uploaderName || 'YouTube Канал';
          return {
            videoId: vid,
            title: it.title || 'Видео YouTube',
            channelId: it.uploaderUrl?.split('/').pop() || `UC_${vid}`,
            channelName,
            channelAvatar: channelName.slice(0, 2).toUpperCase(),
            channelAccent: '#06B6D4',
            views: it.views ? `${it.views.toLocaleString('ru-RU')} просм.` : 'YouTube',
            publishedAt: it.uploadedDate || 'YouTube',
            duration: Number(it.duration) || 360,
            thumbnail: it.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            streamUrl: '',
            category: 'Технологии' as const,
            description: `Результат поиска YouTube (${vid}).`,
          };
        })
        .filter((v) => /^[a-zA-Z0-9_-]{11}$/.test(v.videoId));

      if (videoItems.length > 0) {
        return { videos: videoItems, source: 'public-api' };
      }
    } catch {
      // try next Piped instance
    }
  }

  // 4. Public Invidious CORS search APIs
  for (const instance of INVIDIOUS_PUBLIC_APIS) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      const res = await fetch(
        `${instance}/api/v1/search?q=${encodeURIComponent(q)}&type=video`,
        { signal: controller.signal }
      );
      window.clearTimeout(timer);

      if (!res.ok) continue;
      const data = (await res.json()) as Array<{
        videoId?: string;
        title?: string;
        author?: string;
        authorId?: string;
        viewCountText?: string;
        publishedText?: string;
        lengthSeconds?: number;
        videoThumbnails?: Array<{ url?: string }>;
      }>;

      const mapped = (Array.isArray(data) ? data : [])
        .filter((it) => it.videoId)
        .slice(0, 15)
        .map((it) => {
          const vid = it.videoId!;
          const channelName = it.author || 'YouTube Канал';
          return {
            videoId: vid,
            title: it.title || 'Видео YouTube',
            channelId: it.authorId || `UC_${vid}`,
            channelName,
            channelAvatar: channelName.slice(0, 2).toUpperCase(),
            channelAccent: '#8B5CF6',
            views: it.viewCountText || 'YouTube',
            publishedAt: it.publishedText || 'YouTube',
            duration: Number(it.lengthSeconds) || 360,
            thumbnail:
              it.videoThumbnails?.[0]?.url ||
              `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            streamUrl: '',
            category: 'Технологии' as const,
            description: `Результат поиска YouTube (${vid}).`,
          };
        });

      if (mapped.length > 0) {
        return { videos: mapped, source: 'public-api' };
      }
    } catch {
      // try next Invidious instance
    }
  }

  // 5. Fallback to local catalog match
  const lower = q.toLowerCase();
  const localMatches = DEMO_VIDEOS.filter(
    (v) =>
      v.title.toLowerCase().includes(lower) ||
      v.channelName.toLowerCase().includes(lower) ||
      v.category.toLowerCase().includes(lower)
  );
  return { videos: localMatches, source: 'local' };
}

export async function fetchVideoStream(
  urlOrId: string,
  existingMeta?: VideoItem
): Promise<VideoItem> {
  const extractedId = extractYouTubeVideoId(urlOrId) || existingMeta?.videoId || null;

  // 1. Custom FastAPI + yt-dlp backend
  if (!API_CONFIG.USE_MOCK_DATA && API_CONFIG.ACTIVE_BACKEND_URL) {
    const base = API_CONFIG.ACTIVE_BACKEND_URL.replace(/\/$/, '');
    const targetUrl = extractedId
      ? `https://www.youtube.com/watch?v=${extractedId}`
      : urlOrId;

    let response: Response;
    try {
      response = await fetch(
        `${base}/api/stream?url=${encodeURIComponent(targetUrl)}`,
        { headers: getBackendRequestHeaders(base) }
      );
    } catch {
      throw new Error(
        'Сервер потоков не отвечает. Проверьте, запущены ли main.py и cloudflared на ПК, или сбросьте адрес в Настройках.'
      );
    }

    if (!response.ok) {
      throw new Error(`Ошибка сервера потоков (${response.status})`);
    }

    const data = await response.json();
    const resolvedId = data.videoId || extractedId || 'custom';
    let resolvedStreamUrl: string = data.streamUrl;

    if (
      resolvedStreamUrl &&
      base.toLowerCase().includes('pinggy') &&
      typeof window !== 'undefined'
    ) {
      if (
        window.location.hostname.endsWith('.workers.dev') ||
        window.location.hostname.endsWith('.pages.dev')
      ) {
        resolvedStreamUrl = `/api/tunnel-proxy?base=${encodeURIComponent(
          base
        )}&v=${encodeURIComponent(resolvedId)}`;
      } else {
        let swActive = Boolean(navigator.serviceWorker?.controller);
        if (!swActive && 'serviceWorker' in navigator) {
          try {
            await Promise.race([
              new Promise<void>((resolve) => {
                if (navigator.serviceWorker.controller) {
                  resolve();
                  return;
                }
                const onChange = () => {
                  navigator.serviceWorker.removeEventListener('controllerchange', onChange);
                  resolve();
                };
                navigator.serviceWorker.addEventListener('controllerchange', onChange);
                navigator.serviceWorker.ready.then(() => {
                  if (navigator.serviceWorker.controller) resolve();
                }).catch(() => {});
              }),
              new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
            ]);
            swActive = Boolean(navigator.serviceWorker.controller);
          } catch {
            swActive = false;
          }
        }

        if (swActive) {
          resolvedStreamUrl = `/__tunnel_proxy__?base=${encodeURIComponent(
            base
          )}&v=${encodeURIComponent(resolvedId)}`;
        }
      }
    }

    return {
      videoId: resolvedId,
      title: data.title || existingMeta?.title || 'Видео из YouTube',
      channelId: data.channelId || existingMeta?.channelId || `UC_${resolvedId}`,
      channelName: data.channelName || existingMeta?.channelName || 'YouTube Канал',
      channelAvatar: (data.channelName || existingMeta?.channelName || 'YT').slice(0, 2).toUpperCase(),
      channelAccent: '#3B82F6',
      views: data.views || existingMeta?.views || 'Прямой поток',
      publishedAt: data.publishedAt || existingMeta?.publishedAt || 'Сегодня',
      duration: Number(data.duration) || existingMeta?.duration || 600,
      thumbnail: data.thumbnail || existingMeta?.thumbnail || '/src/assets/images/thumb_tech_chips_1797095910864.jpg',
      streamUrl: resolvedStreamUrl,
      category: existingMeta?.category || 'Технологии',
      description: 'Воспроизведение через подключенный FastAPI + yt-dlp бэкенд без рекламы.',
    };
  }

  if (!extractedId) {
    throw new Error('Не удалось распознать ссылку или ID видео YouTube');
  }

  const demoMatch = DEMO_VIDEOS.find((v) => v.videoId === extractedId);
  if (demoMatch && !existingMeta) {
    return demoMatch;
  }

  // 2. Try Cloudflare Pages Edge Function /api/stream
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const edgeRes = await fetch(
      `/api/stream?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${extractedId}`)}`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);

    if (edgeRes.ok) {
      const contentType = edgeRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await edgeRes.json();
        return {
          videoId: extractedId,
          title: existingMeta?.title || data.title || `Видео YouTube (${extractedId})`,
          channelId: existingMeta?.channelId || data.channelId || `UC_${extractedId}`,
          channelName: existingMeta?.channelName || data.channelName || 'YouTube Канал',
          channelAvatar: (existingMeta?.channelName || data.channelName || 'YT').slice(0, 2).toUpperCase(),
          channelAccent: existingMeta?.channelAccent || '#06B6D4',
          views: existingMeta?.views || data.views || 'YouTube',
          publishedAt: existingMeta?.publishedAt || data.publishedAt || 'YouTube',
          duration: Number(data.duration) || existingMeta?.duration || 360,
          thumbnail: existingMeta?.thumbnail || data.thumbnail || `https://i.ytimg.com/vi/${extractedId}/hqdefault.jpg`,
          streamUrl: data.streamUrl || '',
          isFallbackStream: !data.streamUrl,
          category: existingMeta?.category || 'Технологии',
          description: data.isDirectStream
            ? `Прямой поток YouTube (${extractedId}) без рекламы со SponsorBlock.`
            : `Воспроизведение выбранного видео YouTube (${extractedId}) с автоматическим пропуском интеграций SponsorBlock.`,
        };
      }
    }
  } catch {
    // ignore and try Piped/fallback
  }

  // 3. Race public Piped and Invidious stream APIs directly from browser
  try {
    const fetchPipedStream = async (instance: string): Promise<VideoItem> => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(`${instance}/streams/${encodeURIComponent(extractedId)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Piped HTTP error');
        const data = (await res.json()) as {
          title?: string;
          uploader?: string;
          duration?: number;
          thumbnailUrl?: string;
          videoStreams?: Array<{
            url?: string;
            mimeType?: string;
            videoOnly?: boolean;
            quality?: string;
          }>;
        };
        const mp4Streams = (data.videoStreams || []).filter(
          (s) => !s.videoOnly && s.url && s.mimeType?.includes('mp4')
        );
        const muxed =
          mp4Streams.find((s) => /720p|1080p/.test(s.quality || '')) ||
          mp4Streams.find((s) => /\d+p/.test(s.quality || '')) ||
          mp4Streams[0];
        if (!muxed?.url) throw new Error('No Piped MP4');

        return {
          videoId: extractedId,
          title: existingMeta?.title || data.title || `Видео YouTube (${extractedId})`,
          channelId: existingMeta?.channelId || `UC_${extractedId}`,
          channelName: existingMeta?.channelName || data.uploader || 'YouTube Канал',
          channelAvatar: (existingMeta?.channelName || data.uploader || 'YT').slice(0, 2).toUpperCase(),
          channelAccent: existingMeta?.channelAccent || '#06B6D4',
          views: existingMeta?.views || 'YouTube',
          publishedAt: existingMeta?.publishedAt || 'YouTube',
          duration: Number(data.duration) || existingMeta?.duration || 360,
          thumbnail: existingMeta?.thumbnail || data.thumbnailUrl || `https://i.ytimg.com/vi/${extractedId}/hqdefault.jpg`,
          streamUrl: muxed.url,
          isFallbackStream: false,
          category: existingMeta?.category || 'Технологии',
          description: `Прямой поток YouTube (${extractedId}) без рекламы со SponsorBlock.`,
        };
      } finally {
        window.clearTimeout(timer);
      }
    };

    const fetchInvidiousStream = async (instance: string): Promise<VideoItem> => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(`${instance}/api/v1/videos/${encodeURIComponent(extractedId)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Invidious HTTP error');
        const data = (await res.json()) as {
          title?: string;
          author?: string;
          authorId?: string;
          lengthSeconds?: number;
          videoThumbnails?: Array<{ url?: string }>;
          formatStreams?: Array<{ url?: string; type?: string; qualityLabel?: string }>;
        };
        const mp4Formats = (data.formatStreams || []).filter(
          (f) => f.url && f.type?.includes('video/mp4')
        );
        const preferred =
          mp4Formats.find((f) => /720p|1080p/.test(f.qualityLabel || '')) || mp4Formats[0];
        if (!preferred?.url) throw new Error('No Invidious MP4');

        return {
          videoId: extractedId,
          title: existingMeta?.title || data.title || `Видео YouTube (${extractedId})`,
          channelId: existingMeta?.channelId || data.authorId || `UC_${extractedId}`,
          channelName: existingMeta?.channelName || data.author || 'YouTube Канал',
          channelAvatar: (existingMeta?.channelName || data.author || 'YT').slice(0, 2).toUpperCase(),
          channelAccent: existingMeta?.channelAccent || '#06B6D4',
          views: existingMeta?.views || 'YouTube',
          publishedAt: existingMeta?.publishedAt || 'YouTube',
          duration: Number(data.lengthSeconds) || existingMeta?.duration || 360,
          thumbnail: existingMeta?.thumbnail || data.videoThumbnails?.[0]?.url || `https://i.ytimg.com/vi/${extractedId}/hqdefault.jpg`,
          streamUrl: preferred.url,
          isFallbackStream: false,
          category: existingMeta?.category || 'Технологии',
          description: `Прямой поток YouTube (${extractedId}) без рекламы со SponsorBlock.`,
        };
      } finally {
        window.clearTimeout(timer);
      }
    };

    return await Promise.any([
      ...PIPED_PUBLIC_APIS.map((inst) => fetchPipedStream(inst)),
      ...INVIDIOUS_PUBLIC_APIS.map((inst) => fetchInvidiousStream(inst)),
    ]);
  } catch {
    // Public instances unavailable or CORS-blocked — fall back to metadata + YouTube player
  }

  // 4. Fetch YouTube oEmbed metadata (when opened via raw URL) and play exact YouTube videoId with SponsorBlock
  let oembedTitle = existingMeta?.title;
  let oembedChannel = existingMeta?.channelName;
  if (!oembedTitle) {
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(
          `https://www.youtube.com/watch?v=${extractedId}`
        )}&format=json`
      );
      if (oembedRes.ok) {
        const oembed = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
        };
        oembedTitle = oembed.title || oembedTitle;
        oembedChannel = oembed.author_name || oembedChannel;
      }
    } catch {
      // ignore
    }
  }

  return {
    videoId: extractedId,
    title: oembedTitle || `Видео YouTube (${extractedId})`,
    channelId: existingMeta?.channelId || `UC_${extractedId}`,
    channelName: oembedChannel || 'YouTube Канал',
    channelAvatar: (oembedChannel || existingMeta?.channelAvatar || 'YT').slice(0, 2).toUpperCase(),
    channelAccent: existingMeta?.channelAccent || '#06B6D4',
    views: existingMeta?.views || 'YouTube',
    publishedAt: existingMeta?.publishedAt || 'YouTube',
    duration: existingMeta?.duration || 360,
    thumbnail: existingMeta?.thumbnail || `https://i.ytimg.com/vi/${extractedId}/hqdefault.jpg`,
    streamUrl: '',
    isFallbackStream: true,
    category: existingMeta?.category || 'Технологии',
    description: `Воспроизведение выбранного видео YouTube (${extractedId}) с автопропуском сегментов SponsorBlock из базы sponsor.ajay.app.`,
  };
}

export async function fetchRelatedVideos(
  currentVideo: VideoItem
): Promise<VideoItem[]> {
  const vid = currentVideo.videoId;
  const isDemo = DEMO_VIDEOS.some((d) => d.videoId === vid);

  // 1. Custom FastAPI + yt-dlp backend if configured
  if (!API_CONFIG.USE_MOCK_DATA && API_CONFIG.ACTIVE_BACKEND_URL) {
    try {
      const base = API_CONFIG.ACTIVE_BACKEND_URL.replace(/\/$/, '');
      const res = await fetch(
        `${base}/api/related?v=${encodeURIComponent(vid)}&title=${encodeURIComponent(
          currentVideo.title
        )}`,
        { headers: getBackendRequestHeaders(base) }
      );
      if (res.ok) {
        const data = await res.json();
        const rawItems = Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : [];
        const mapped = rawItems
          .filter((it: Record<string, unknown>) => String(it.videoId || '') !== vid)
          .slice(0, 12)
          .map((item: Record<string, unknown>) => ({
            videoId: String(item.videoId || ''),
            title: String(item.title || 'Видео YouTube'),
            channelId: String(item.channelId || `UC_${item.videoId}`),
            channelName: String(item.channelName || 'YouTube Канал'),
            channelAvatar: String(item.channelName || 'YT').slice(0, 2).toUpperCase(),
            channelAccent: '#3B82F6',
            views: String(item.views || 'YouTube'),
            publishedAt: String(item.publishedAt || 'YouTube'),
            duration: Number(item.duration) || 360,
            thumbnail: String(item.thumbnail || ''),
            streamUrl: String(item.streamUrl || ''),
            category: currentVideo.category || 'Технологии',
            description: String(item.description || 'Рекомендация YouTube.'),
          }));
        if (mapped.length > 0) return mapped;
      }
    } catch {
      // fall through
    }
  }

  // 2. Cloudflare Worker / Pages Function (/api/related)
  if (!isDemo) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      const edgeRes = await fetch(
        `/api/related?v=${encodeURIComponent(vid)}&title=${encodeURIComponent(
          currentVideo.title
        )}`,
        { signal: controller.signal }
      );
      window.clearTimeout(timer);

      if (edgeRes.ok) {
        const contentType = edgeRes.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await edgeRes.json()) as {
            items?: Array<{
              videoId: string;
              title: string;
              channelId: string;
              channelName: string;
              views: string;
              publishedAt: string;
              duration: number;
              thumbnail: string;
            }>;
          };
          if (Array.isArray(data.items) && data.items.length > 0) {
            return data.items
              .filter((it) => it.videoId !== vid)
              .slice(0, 12)
              .map((item) => ({
                videoId: item.videoId,
                title: item.title,
                channelId: item.channelId,
                channelName: item.channelName,
                channelAvatar: item.channelName.slice(0, 2).toUpperCase() || 'YT',
                channelAccent: '#06B6D4',
                views: item.views,
                publishedAt: item.publishedAt,
                duration: item.duration || 360,
                thumbnail: item.thumbnail,
                streamUrl: '',
                category: currentVideo.category || 'Технологии',
                description: `Похожее видео YouTube (${item.videoId}) со SponsorBlock.`,
              }));
          }
        }
      }
    } catch {
      // fall through to Piped/search
    }
  }

  // 3. Public Piped relatedStreams
  if (!isDemo) {
    for (const instance of PIPED_PUBLIC_APIS) {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 3500);
        const res = await fetch(`${instance}/streams/${encodeURIComponent(vid)}`, {
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        if (!res.ok) continue;

        const data = (await res.json()) as {
          relatedStreams?: Array<{
            url?: string;
            type?: string;
            title?: string;
            thumbnail?: string;
            uploaderName?: string;
            uploaderUrl?: string;
            uploadedDate?: string;
            duration?: number;
            views?: number;
          }>;
        };

        const mapped = (data.relatedStreams || [])
          .filter((it) => it.url && (it.type === 'stream' || !it.type))
          .map((it) => {
            const relId =
              extractYouTubeVideoId(
                it.url?.includes('watch') ? `https://youtube.com${it.url}` : it.url || ''
              ) || (it.url || '').replace('/watch?v=', '').slice(0, 11);
            const channelName = it.uploaderName || 'YouTube Канал';
            return {
              videoId: relId,
              title: it.title || 'Видео YouTube',
              channelId: it.uploaderUrl?.split('/').pop() || `UC_${relId}`,
              channelName,
              channelAvatar: channelName.slice(0, 2).toUpperCase(),
              channelAccent: '#8B5CF6',
              views: it.views ? `${it.views.toLocaleString('ru-RU')} просм.` : 'YouTube',
              publishedAt: it.uploadedDate || 'YouTube',
              duration: Number(it.duration) || 360,
              thumbnail: it.thumbnail || `https://i.ytimg.com/vi/${relId}/hqdefault.jpg`,
              streamUrl: '',
              category: currentVideo.category || 'Технологии',
              description: `Рекомендованное видео YouTube (${relId}).`,
            };
          })
          .filter((v) => /^[a-zA-Z0-9_-]{11}$/.test(v.videoId) && v.videoId !== vid)
          .slice(0, 12);

        if (mapped.length > 0) return mapped;
      } catch {
        // try next Piped instance
      }
    }
  }

  // 4. Keyword search fallback (works across search API or local catalog)
  if (!isDemo) {
    const cleanTopic = currentVideo.title
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 4)
      .join(' ');
    const querySeed = cleanTopic || currentVideo.channelName;
    if (querySeed) {
      try {
        const searchRes = await searchYouTubeVideos(querySeed);
        const filtered = searchRes.videos.filter((v) => v.videoId !== vid).slice(0, 10);
        if (filtered.length > 0) return filtered;
      } catch {
        // ignore
      }
    }
  }

  // 5. Curated demo catalog recommendations (matching category first)
  const sameCategory = DEMO_VIDEOS.filter(
    (v) => v.videoId !== vid && v.category === currentVideo.category
  );
  const others = DEMO_VIDEOS.filter(
    (v) => v.videoId !== vid && v.category !== currentVideo.category
  );
  return [...sameCategory, ...others];
}

function buildFallbackSegments(): SponsorSegment[] {
  return [
    {
      uuid: 'demo-sponsor-5-15',
      category: 'sponsor',
      start: 5,
      end: 15,
      actionType: 'skip',
    },
    {
      uuid: 'demo-selfpromo-35-50',
      category: 'selfpromo',
      start: 35,
      end: 50,
      actionType: 'skip',
    },
  ];
}

export async function fetchSponsorSegments(
  videoId: string,
  maxDuration?: number,
  useDemoFallback = false
): Promise<{ segments: SponsorSegment[]; source: 'api' | 'fallback' }> {
  const categoriesJson = JSON.stringify(SUPPORTED_CATEGORIES);
  const endpoint = `${API_CONFIG.SPONSORBLOCK_API}?videoID=${encodeURIComponent(
    videoId
  )}&categories=${encodeURIComponent(categoriesJson)}`;

  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);

    const response = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    if (!response.ok) {
      return useDemoFallback
        ? { segments: buildFallbackSegments(), source: 'fallback' }
        : { segments: [], source: 'api' };
    }

    const raw = (await response.json()) as Array<{
      UUID?: string;
      category?: string;
      segment?: [number, number];
      actionType?: string;
    }>;

    if (!Array.isArray(raw) || raw.length === 0) {
      return useDemoFallback
        ? { segments: buildFallbackSegments(), source: 'fallback' }
        : { segments: [], source: 'api' };
    }

    const parsed: SponsorSegment[] = raw
      .filter(
        (item) =>
          Array.isArray(item.segment) &&
          item.segment.length === 2 &&
          typeof item.segment[0] === 'number' &&
          typeof item.segment[1] === 'number' &&
          item.segment[1] > item.segment[0] + 0.4 &&
          SUPPORTED_CATEGORIES.includes(item.category as SponsorCategory)
      )
      .map((item, idx) => ({
        uuid: item.UUID || `${videoId}-seg-${idx}`,
        category: item.category as SponsorCategory,
        start: Number(item.segment![0].toFixed(2)),
        end: Number(item.segment![1].toFixed(2)),
        actionType: item.actionType || 'skip',
      }))
      // Only clamp to maxDuration for demo MP4 clips (real YouTube videos may report 360s placeholder duration)
      .filter((seg) => !useDemoFallback || !maxDuration || seg.start < maxDuration - 1)
      .map((seg) =>
        useDemoFallback && maxDuration && seg.end > maxDuration
          ? { ...seg, end: Math.max(seg.start + 1, maxDuration - 0.5) }
          : seg
      )
      .sort((a, b) => a.start - b.start);

    if (parsed.length === 0) {
      return useDemoFallback
        ? { segments: buildFallbackSegments(), source: 'fallback' }
        : { segments: [], source: 'api' };
    }

    return { segments: parsed, source: 'api' };
  } catch {
    return useDemoFallback
      ? { segments: buildFallbackSegments(), source: 'fallback' }
      : { segments: [], source: 'api' };
  }
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
