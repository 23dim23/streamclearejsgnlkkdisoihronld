// Cloudflare Pages / Worker Function: GET /api/related?v=VIDEO_ID&title=...
// Fetches real YouTube related ("Up Next") videos from YouTube's watch page ytInitialData,
// falling back to YouTube search by video title if compactVideoRenderer is unavailable.

interface RelatedVideoItem {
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

function extractText(obj: unknown): string {
  if (!obj || typeof obj !== 'object') return '';
  const o = obj as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof o.simpleText === 'string') return o.simpleText;
  if (Array.isArray(o.runs)) return o.runs.map((r) => r.text || '').join('');
  return '';
}

function collectNodesByKey(
  node: unknown,
  keys: string[],
  out: Array<{ key: string; data: Record<string, unknown> }>
) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectNodesByKey(item, keys, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const key of keys) {
    if (obj[key] && typeof obj[key] === 'object') {
      out.push({ key, data: obj[key] as Record<string, unknown> });
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectNodesByKey(val, keys, out);
  }
}

function parseRendererToItem(
  r: Record<string, unknown>,
  excludeVideoId: string
): RelatedVideoItem | null {
  const videoId = typeof r.videoId === 'string' ? r.videoId : '';
  if (!videoId || videoId === excludeVideoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return null;
  }

  const title = extractText(r.title) || 'Видео YouTube';
  const channelObj = (r.longBylineText || r.shortBylineText || r.ownerText) as
    | {
        runs?: Array<{
          text?: string;
          navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
        }>;
      }
    | undefined;

  const channelName =
    extractText(channelObj) || 'YouTube Канал';
  const channelId =
    channelObj?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
    `UC_${videoId}`;

  const lengthText = extractText(r.lengthText);
  const duration = lengthText ? parseDurationText(lengthText) : 360;
  const views = extractText(r.shortViewCountText) || extractText(r.viewCountText) || 'YouTube';
  const publishedAt = extractText(r.publishedTimeText) || 'YouTube';

  return {
    videoId,
    title,
    channelId,
    channelName,
    views,
    publishedAt,
    duration,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

export const onRequestGet = async (context: { request: Request }) => {
  const url = new URL(context.request.url);
  const videoId = url.searchParams.get('v')?.trim() || '';
  const fallbackTitle = url.searchParams.get('title')?.trim() || '';

  if (!videoId && !fallbackTitle) {
    return new Response(JSON.stringify({ items: [] }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  const items: RelatedVideoItem[] = [];
  const seen = new Set<string>();

  // 1. Fetch YouTube watch page for real compactVideoRenderer recommendations
  if (videoId) {
    try {
      const watchRes = await fetch(
        `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=ru&gl=RU`,
        {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'accept-language': 'ru-RU,ru;q=0.9,en-US;q=0.8',
          },
        }
      );

      const html = await watchRes.text();
      const match =
        html.match(/var ytInitialData = (\{.+?\});<\/script>/s) ||
        html.match(/window\["ytInitialData"\] = (\{.+?\});/s);

      if (match?.[1]) {
        const ytData = JSON.parse(match[1]);
        const collected: Array<{ key: string; data: Record<string, unknown> }> = [];
        collectNodesByKey(
          ytData,
          ['compactVideoRenderer', 'videoWithContextRenderer', 'gridVideoRenderer'],
          collected
        );

        for (const entry of collected) {
          const parsed = parseRendererToItem(entry.data, videoId);
          if (!parsed || seen.has(parsed.videoId)) continue;
          seen.add(parsed.videoId);
          items.push(parsed);
          if (items.length >= 12) break;
        }
      }
    } catch {
      // Fall through to title search
    }
  }

  // 2. Fallback: search YouTube by video title when watch page returns no recommendations
  if (items.length === 0 && fallbackTitle) {
    try {
      const searchRes = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(
          fallbackTitle
        )}&hl=ru&gl=RU`,
        {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'accept-language': 'ru-RU,ru;q=0.9,en-US;q=0.8',
          },
        }
      );
      const html = await searchRes.text();
      const match =
        html.match(/var ytInitialData = (\{.+?\});<\/script>/s) ||
        html.match(/window\["ytInitialData"\] = (\{.+?\});/s);

      if (match?.[1]) {
        const ytData = JSON.parse(match[1]);
        const collected: Array<{ key: string; data: Record<string, unknown> }> = [];
        collectNodesByKey(ytData, ['videoRenderer'], collected);

        for (const entry of collected) {
          const parsed = parseRendererToItem(entry.data, videoId);
          if (!parsed || seen.has(parsed.videoId)) continue;
          seen.add(parsed.videoId);
          items.push(parsed);
          if (items.length >= 12) break;
        }
      }
    } catch {
      // ignore
    }
  }

  return new Response(JSON.stringify({ items }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=180',
    },
  });
};
