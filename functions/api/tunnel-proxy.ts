// Cloudflare Pages / Worker Function: GET /api/tunnel-proxy?base=...&v=...
// Proxies direct MP4 streams from a user's validated temporary tunnel (Pinggy / Cloudflare / localhost.run)
// so <video> elements bypass Pinggy's interstitial screen cleanly.

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_TUNNEL_SUFFIXES = [
  '.pinggy-free.link',
  '.free.pinggy.net',
  '.pinggy.link',
  '.trycloudflare.com',
  '.lhr.life',
];

function validateTunnelOrigin(rawBase: string): string | null {
  try {
    const parsed = new URL(rawBase);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    const host = parsed.hostname.toLowerCase();
    const allowed = ALLOWED_TUNNEL_SUFFIXES.some((suffix) =>
      host.endsWith(suffix)
    );
    return allowed ? parsed.origin : null;
  } catch {
    return null;
  }
}

export const onRequestGet = async (context: { request: Request }) => {
  const reqUrl = new URL(context.request.url);
  const rawBase = reqUrl.searchParams.get('base') || '';
  const videoId = reqUrl.searchParams.get('v') || '';

  const tunnelOrigin = validateTunnelOrigin(rawBase);
  if (!tunnelOrigin || !YOUTUBE_ID_RE.test(videoId)) {
    return new Response('Invalid tunnel proxy target', { status: 400 });
  }

  const upstreamUrl = `${tunnelOrigin}/api/proxy?v=${encodeURIComponent(videoId)}`;
  const headers = new Headers();
  const range = context.request.headers.get('range');
  if (range) {
    headers.set('Range', range);
  }
  headers.set('X-Pinggy-No-Screen', '1');

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
    });

    if (upstreamRes.status >= 400) {
      return new Response(`Upstream tunnel error (${upstreamRes.status})`, {
        status: 502,
      });
    }

    const respHeaders = new Headers();
    for (const h of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
    ]) {
      const val = upstreamRes.headers.get(h);
      if (val) respHeaders.set(h, val);
    }
    respHeaders.set('cache-control', 'no-store');

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: respHeaders,
    });
  } catch {
    return new Response('Tunnel proxy unreachable', { status: 502 });
  }
};
