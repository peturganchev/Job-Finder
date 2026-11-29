export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  BACKEND_API_URL?: string;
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
              "Access-Control-Allow-Origin": "*",
            }
          }
        );
      }

      // Изграждане на целевия URL към бекенда
      const cleanBase = backendUrl.endsWith('/') ? backendUrl.slice(0, -1) : backendUrl;
      const targetUrl = new URL(url.pathname + url.search, cleanBase);

      // Клониране и препращане на заявката към бекенда (Reverse Proxy)
      const forwardRequest = new Request(targetUrl.toString(), {
        method: request.method,
        headers: request.headers,
        body: request.body,
        redirect: 'follow',
      });

      try {
        const response = await fetch(forwardRequest);
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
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
    const assetResponse = await env.ASSETS.fetch(request);
    const secured = new Response(assetResponse.body, assetResponse);
    secured.headers.set("X-Content-Type-Options", "nosniff");
    secured.headers.set("X-Frame-Options", "DENY");
    secured.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    secured.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    secured.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    return secured;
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
