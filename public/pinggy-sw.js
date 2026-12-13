const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_TUNNEL_HOST_SUFFIXES = [
  '.pinggy-free.link',
  '.free.pinggy.net',
  '.pinggy.link',
];

function isAllowedTunnelBase(rawBase) {
  try {
    const parsed = new URL(rawBase);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    const host = parsed.hostname.toLowerCase();
    const ok = ALLOWED_TUNNEL_HOST_SUFFIXES.some((suffix) =>
      host.endsWith(suffix)
    );
    return ok ? parsed.origin : null;
  } catch {
    return null;
  }
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const reqUrl = new URL(event.request.url);
  if (
    reqUrl.origin !== self.location.origin ||
    reqUrl.pathname !== '/__tunnel_proxy__'
  ) {
    return;
  }

  const rawBase = reqUrl.searchParams.get('base') || '';
  const videoId = reqUrl.searchParams.get('v') || '';
  const tunnelOrigin = isAllowedTunnelBase(rawBase);

  if (!tunnelOrigin || !YOUTUBE_ID_RE.test(videoId)) {
    event.respondWith(new Response('Bad proxy target', { status: 400 }));
    return;
  }

  const upstreamUrl = `${tunnelOrigin}/api/proxy?v=${encodeURIComponent(
    videoId
  )}`;
  const headers = new Headers();
  const range = event.request.headers.get('range');
  if (range) {
    headers.set('Range', range);
  }
  headers.set('X-Pinggy-No-Screen', '1');

  event.respondWith(
    fetch(upstreamUrl, {
      method: 'GET',
      headers,
      mode: 'cors',
      credentials: 'omit',
    })
  );
});
