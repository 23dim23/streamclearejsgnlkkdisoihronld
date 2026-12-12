// Cloudflare Pages Function: GET /api/stream?url=...
// Resolves real YouTube video metadata + attempts stream resolution via Piped API on Cloudflare edge.

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
  'https://pipedapi.adminforge.de',
];

const OPEN_FALLBACK_MP4 =
  'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';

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

  for (const instance of PIPED_INSTANCES) {
    try {
      const res = await fetch(`${instance}/streams/${encodeURIComponent(videoId)}`);
      if (!res.ok) continue;
      const data = (await res.json()) as {
        title?: string;
        uploader?: string;
        uploaderUrl?: string;
        views?: number;
        uploadDate?: string;
        duration?: number;
        thumbnailUrl?: string;
        videoStreams?: Array<{ url?: string; mimeType?: string; videoOnly?: boolean; quality?: string }>;
      };

      const muxedMp4 = data.videoStreams?.find(
        (s) => !s.videoOnly && s.url && (s.mimeType?.includes('mp4') || s.quality?.includes('720') || s.quality?.includes('360'))
      );

      if (data.title) {
        return new Response(
          JSON.stringify({
            videoId,
            title: data.title,
            channelId: data.uploaderUrl?.split('/').pop() || `UC_${videoId}`,
            channelName: data.uploader || 'YouTube Канал',
            views: data.views ? `${data.views.toLocaleString('ru-RU')} просм.` : 'YouTube',
            publishedAt: data.uploadDate || 'YouTube',
            duration: Number(data.duration) || 360,
            thumbnail: data.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            streamUrl: muxedMp4?.url || OPEN_FALLBACK_MP4,
            isDirectStream: Boolean(muxedMp4?.url),
          }),
          {
            headers: { 'content-type': 'application/json; charset=utf-8' },
          }
        );
      }
    } catch {
      // try next instance
    }
  }

  // Fallback to YouTube oEmbed for accurate title/channel + open CDN stream for SponsorBlock playback
  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`
    );
    if (oembedRes.ok) {
      const oembed = (await oembedRes.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
      return new Response(
        JSON.stringify({
          videoId,
          title: oembed.title || `Видео YouTube (${videoId})`,
          channelId: `UC_${videoId}`,
          channelName: oembed.author_name || 'YouTube Канал',
          views: 'YouTube',
          publishedAt: 'YouTube',
          duration: 596,
          thumbnail: oembed.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          streamUrl: OPEN_FALLBACK_MP4,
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
      streamUrl: OPEN_FALLBACK_MP4,
      isDirectStream: false,
    }),
    { headers: { 'content-type': 'application/json; charset=utf-8' } }
  );
};
