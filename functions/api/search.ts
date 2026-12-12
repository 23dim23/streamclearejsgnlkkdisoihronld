// Cloudflare Pages Function: GET /api/search?q=...
// Fetches real YouTube search results directly from Cloudflare's edge network.

interface VideoSearchResult {
  videoId: string;
  title: string;
  channelId: string;
  channelName: string;
  views: string;
  publishedAt: string;
  duration: number;
  thumbnail: string;
}

function parseDurationText(text: string): number {
  const parts = text.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => Number.isNaN(n))) return 300;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 300;
}

function collectVideoRenderers(node: unknown, out: Record<string, unknown>[]) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectVideoRenderers(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    out.push(obj.videoRenderer as Record<string, unknown>);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectVideoRenderers(val, out);
  }
}

export const onRequestGet = async (context: { request: Request }) => {
  const url = new URL(context.request.url);
  const query = url.searchParams.get('q')?.trim() || '';

  if (!query) {
    return new Response(JSON.stringify({ items: [] }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  try {
    const ytRes = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=ru&gl=RU`,
      {
        headers: {
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'accept-language': 'ru-RU,ru;q=0.9,en-US;q=0.8',
        },
      }
    );

    const html = await ytRes.text();
    const match =
      html.match(/var ytInitialData = (\{.+?\});<\/script>/s) ||
      html.match(/window\["ytInitialData"\] = (\{.+?\});/s);

    if (!match?.[1]) {
      return new Response(JSON.stringify({ items: [] }), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    const ytData = JSON.parse(match[1]);
    const renderers: Record<string, unknown>[] = [];
    collectVideoRenderers(ytData, renderers);

    const items: VideoSearchResult[] = [];
    const seen = new Set<string>();

    for (const r of renderers) {
      const videoId = typeof r.videoId === 'string' ? r.videoId : '';
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);

      const titleObj = r.title as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
      const title =
        titleObj?.runs?.map((t) => t.text || '').join('') ||
        titleObj?.simpleText ||
        'Видео YouTube';

      const ownerObj = r.ownerText as {
        runs?: Array<{ text?: string; navigationEndpoint?: { browseEndpoint?: { browseId?: string } } }>;
      } | undefined;
      const channelName = ownerObj?.runs?.[0]?.text || 'YouTube Канал';
      const channelId =
        ownerObj?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || `UC_${videoId}`;

      const lengthObj = r.lengthText as { simpleText?: string } | undefined;
      const duration = lengthObj?.simpleText ? parseDurationText(lengthObj.simpleText) : 360;

      const viewObj = r.shortViewCountText as { simpleText?: string } | undefined;
      const views = viewObj?.simpleText || 'YouTube';

      const pubObj = r.publishedTimeText as { simpleText?: string } | undefined;
      const publishedAt = pubObj?.simpleText || 'YouTube';

      items.push({
        videoId,
        title,
        channelId,
        channelName,
        views,
        publishedAt,
        duration,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      });

      if (items.length >= 15) break;
    }

    return new Response(JSON.stringify({ items }), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=120',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ items: [], error: err instanceof Error ? err.message : 'search failed' }),
      {
        status: 500,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }
    );
  }
};
