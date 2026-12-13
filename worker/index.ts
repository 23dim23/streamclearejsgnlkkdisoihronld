import { onRequestGet as handleRelatedGet } from '../functions/api/related';
import { onRequestGet as handleSearchGet } from '../functions/api/search';
import { onRequestGet as handleStreamGet } from '../functions/api/stream';
import { onRequestGet as handleTunnelProxyGet } from '../functions/api/tunnel-proxy';

interface WorkerEnv {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/related') {
      return handleRelatedGet({ request });
    }

    if (url.pathname === '/api/search') {
      return handleSearchGet({ request });
    }

    if (url.pathname === '/api/stream') {
      return handleStreamGet({ request });
    }

    if (url.pathname === '/api/tunnel-proxy') {
      return handleTunnelProxyGet({ request });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const contentType = assetResponse.headers.get('content-type') || '';
    if (
      contentType.includes('text/html') ||
      url.pathname === '/pinggy-sw.js'
    ) {
      const headers = new Headers(assetResponse.headers);
      headers.set('cache-control', 'no-cache, no-store, must-revalidate');
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }

    return assetResponse;
  },
};
