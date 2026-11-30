export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  BACKEND_API_URL?: string;
  PROXY_SECRET?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // 1. Обработка на API заявки към бекенда (/api/...)
    if (url.pathname.startsWith('/api/') || url.pathname === '/docs' || url.pathname === '/openapi.json') {
      const backendUrl = env.BACKEND_API_URL;
      if (!backendUrl) {
        return new Response(
          JSON.stringify({
            error: "Backend API is not configured or offline.",
            message: "Configure BACKEND_API_URL in wrangler.jsonc or Cloudflare variables.",
            status: "service_unavailable"
          }),
          {
            status: 503,
            headers: {
              "content-type": "application/json",
            }
          }
        );
      }

      // Изграждане на целевия URL към бекенда
      const cleanBase = backendUrl.endsWith('/') ? backendUrl.slice(0, -1) : backendUrl;
      const targetUrl = new URL(url.pathname + url.search, cleanBase);

      // Клониране и препращане на заявката към бекенда (Reverse Proxy)
      // X-Client-IP lets the backend rate-limit per visitor; always overwritten so clients can't set it.
      const headers = new Headers(request.headers);
      headers.set('X-Client-IP', request.headers.get('CF-Connecting-IP') || '');
      if (env.PROXY_SECRET) {
        headers.set('X-Proxy-Secret', env.PROXY_SECRET);
      }
      const forwardRequest = new Request(targetUrl.toString(), {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'follow',
      });

      try {
        const response = await fetch(forwardRequest);
        const respHeaders = new Headers(response.headers);
        respHeaders.set('X-Content-Type-Options', 'nosniff');
        respHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        respHeaders.set('Cache-Control', 'no-store');
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: respHeaders,
        });
      } catch (err: any) {
        console.error("Backend fetch failed:", err);
        return new Response(
          JSON.stringify({
            error: "Failed to connect to backend",
          }),
          {
            status: 502,
            headers: { "content-type": "application/json" }
          }
        );
      }
    }

    // 2. Всичко останало се сервира като React SPA от статичните активи на Worker-а
    // Security headers for static assets live in frontend/public/_headers (assets are served before this code runs).
    return env.ASSETS.fetch(request);
  },

  async scheduled(event: any, env: Env, ctx: any): Promise<void> {
    const backendUrl = env.BACKEND_API_URL;
    if (!backendUrl) return;
    const cleanBase = backendUrl.endsWith('/') ? backendUrl.slice(0, -1) : backendUrl;
    try {
      await fetch(`${cleanBase}/api/health`, {
        headers: {
          "User-Agent": "JobFinder-KeepAlive/1.0"
        }
      });
    } catch (err) {
      console.warn('Keep-alive ping error:', err);
    }
  }
};
