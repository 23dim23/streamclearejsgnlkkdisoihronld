// Cloudflare Pages / Worker Function: GET /api/stream?url=...
// Resolves real YouTube video metadata and attempts serverless direct MP4 extraction
// across multiple Piped and Invidious instances in parallel before falling back to YouTube Player.

const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
];

interface ResolvedStreamPayload {
  videoId: string;
  title: string;
  channelId: string;
  channelName: string;
  views: string;
  publishedAt: string;
  duration: number;
  thumbnail: string;
  streamUrl: string;
  isDirectStream: boolean;
}

function extractId(raw: string): string | null {
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const u = new URL(raw);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.split('/').filter(Boolean)[0] || null;
    }
    return u.searchParams.get('v') || u.pathname.split('/').filter(Boolean)[1] || null;
  } catch {
    return null;
  }
}

async function tryPipedInstance(
  instance: string,
  videoId: string
): Promise<ResolvedStreamPayload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3800);
  try {
    const res = await fetch(`${instance}/streams/${encodeURIComponent(videoId)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Piped HTTP ${res.status}`);

    const data = (await res.json()) as {
      title?: string;
      uploader?: string;
      uploaderUrl?: string;
      views?: number;
      uploadDate?: string;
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
    const preferredMp4 =
      mp4Streams.find((s) => /720p|1080p/.test(s.quality || '')) ||
      mp4Streams.find((s) => /\d+p/.test(s.quality || '')) ||
      mp4Streams[0];

    if (!preferredMp4?.url) {
      throw new Error('No progressive MP4 stream');
    }

    return {
      videoId,
      title: data.title || `Видео YouTube (${videoId})`,
      channelId: data.uploaderUrl?.split('/').pop() || `UC_${videoId}`,
      channelName: data.uploader || 'YouTube Канал',
      views: data.views ? `${data.views.toLocaleString('ru-RU')} просм.` : 'YouTube',
      publishedAt: data.uploadDate || 'YouTube',
      duration: Number(data.duration) || 360,
      thumbnail:
        data.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      streamUrl: preferredMp4.url,
      isDirectStream: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function tryInvidiousInstance(
  instance: string,
  videoId: string
): Promise<ResolvedStreamPayload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3800);
  try {
    const res = await fetch(
      `${instance}/api/v1/videos/${encodeURIComponent(videoId)}`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }
    );
    if (!res.ok) throw new Error(`Invidious HTTP ${res.status}`);

    const data = (await res.json()) as {
      title?: string;
      author?: string;
      authorId?: string;
      viewCount?: number;
      publishedText?: string;
      lengthSeconds?: number;
      videoThumbnails?: Array<{ url?: string }>;
      formatStreams?: Array<{
        url?: string;
        type?: string;
        qualityLabel?: string;
      }>;
    };

    const mp4Formats = (data.formatStreams || []).filter(
      (f) => f.url && f.type?.includes('video/mp4')
    );
    const preferred =
      mp4Formats.find((f) => /720p|1080p/.test(f.qualityLabel || '')) ||
      mp4Formats[0];

    if (!preferred?.url) {
      throw new Error('No Invidious MP4 stream');
    }

    const bestThumb =
      data.videoThumbnails?.[0]?.url ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    return {
      videoId,
      title: data.title || `Видео YouTube (${videoId})`,
      channelId: data.authorId || `UC_${videoId}`,
      channelName: data.author || 'YouTube Канал',
      views: data.viewCount
        ? `${data.viewCount.toLocaleString('ru-RU')} просм.`
        : 'YouTube',
      publishedAt: data.publishedText || 'YouTube',
      duration: Number(data.lengthSeconds) || 360,
      thumbnail: bestThumb,
      streamUrl: preferred.url,
      isDirectStream: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

export const onRequestGet = async (context: { request: Request }) => {
  const reqUrl = new URL(context.request.url);
  const target = reqUrl.searchParams.get('url')?.trim() || '';
  const videoId = extractId(target);

  if (!videoId) {
    return new Response(JSON.stringify({ error: 'Invalid YouTube URL or ID' }), {
      status: 400,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  // Try public Piped & Invidious instances in parallel for fastest direct MP4 resolution
  try {
    const resolved = await Promise.any([
      ...PIPED_INSTANCES.map((inst) => tryPipedInstance(inst, videoId)),
      ...INVIDIOUS_INSTANCES.map((inst) => tryInvidiousInstance(inst, videoId)),
    ]);

    return new Response(JSON.stringify(resolved), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  } catch {
    // All public instances unavailable or throttled — fall back to YouTube oEmbed metadata
  }

  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`
      )}&format=json`
    );
    if (oembedRes.ok) {
      const oembed = (await oembedRes.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return new Response(
        JSON.stringify({
          videoId,
          title: oembed.title || `Видео YouTube (${videoId})`,
          channelId: `UC_${videoId}`,
          channelName: oembed.author_name || 'YouTube Канал',
          views: 'YouTube',
          publishedAt: 'YouTube',
          duration: 596,
          thumbnail:
            oembed.thumbnail_url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          streamUrl: '',
          isDirectStream: false,
        }),
        { headers: { 'content-type': 'application/json; charset=utf-8' } }
      );
    }
  } catch {
    // ignore
  }

  return new Response(
    JSON.stringify({
      videoId,
      title: `Видео YouTube (${videoId})`,
      channelId: `UC_${videoId}`,
      channelName: 'YouTube Канал',
      views: 'YouTube',
      publishedAt: 'YouTube',
      duration: 596,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      streamUrl: '',
      isDirectStream: false,
    }),
    { headers: { 'content-type': 'application/json; charset=utf-8' } }
  );
};
