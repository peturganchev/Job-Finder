export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  BACKEND_API_URL?: string;
  PROXY_SECRET?: string;
  INGEST_SECRET?: string;
  ALLOWED_DIGEST_SENDERS?: string;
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
  },

  async email(message: any, env: Env): Promise<void> {
    const backendUrl = env.BACKEND_API_URL;
    const ingestSecret = env.INGEST_SECRET;
    if (!backendUrl || !ingestSecret) {
      console.error('Email ingest skipped: BACKEND_API_URL or INGEST_SECRET missing.');
      return;
    }

    const fromRaw = String(message.from || '');
    const bareFrom = (fromRaw.match(/<([^<>]+)>\s*$/)?.[1] ?? fromRaw).trim().toLowerCase();
    // Strip Gmail +tag / +caf_= auto-forward suffixes before @ when matching allowed senders.
    const normalizedFrom = bareFrom.replace(/\+[^@]+(?=@)/, '');
    const allowedRaw = env.ALLOWED_DIGEST_SENDERS || 'jobs@jobs.bg,archevyn.dev@gmail.com,peturganchev93@gmail.com';
    const allowed = allowedRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(bareFrom) && !allowed.includes(normalizedFrom)) {
      console.warn(`Email ingest rejected sender: ${fromRaw}`);
      return;
    }

    const rawEml = await new Response(message.raw).text();
    if (!rawEml || rawEml.length > 5 * 1024 * 1024) {
      console.warn(`Email ingest skipped: invalid size (${rawEml.length})`);
      return;
    }

    const cleanBase = backendUrl.endsWith('/') ? backendUrl.slice(0, -1) : backendUrl;
    const endpoint = `${cleanBase}/api/jobs/inbound-email`;
    const payload = JSON.stringify({ content: rawEml, format: 'eml' });
    const reqHeaders = {
      'Content-Type': 'application/json',
      'X-Ingest-Secret': ingestSecret,
    };

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(endpoint, { method: 'POST', headers: reqHeaders, body: payload });
        const bodyText = await res.text().catch(() => '');
        if (res.ok) {
          console.log(`Jobs.bg email digest ingested (HTTP ${res.status}): ${bodyText.slice(0, 200)}`);
          return;
        }
        console.warn(`Email ingest attempt ${attempt} failed: HTTP ${res.status} ${bodyText.slice(0, 200)}`);
        if (![502, 503, 504].includes(res.status)) return;
      } catch (err) {
        console.warn(`Email ingest attempt ${attempt} error:`, err);
      }
    }
  }
};
