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

    return env.ASSETS.fetch(request);
  },
};
