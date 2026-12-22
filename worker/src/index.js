/**
 * Mythos Library keep-alive
 *
 * A Cloudflare Cron Trigger fires every 5 minutes and requests the app's
 * lightweight /health endpoint, so the free Render instance (which sleeps
 * after 15 minutes without traffic) stays warm.
 *
 * Deliberately makes ONE request per tick and never retries: if the edge
 * answers 429 or the app is mid-deploy, the next tick is only 5 minutes away.
 */

const TIMEOUT_MS = 60_000;

async function ping(env) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(env.HEALTH_URL, {
      headers: { 'user-agent': 'keepalive-ping (Cloudflare Worker)' },
      signal: controller.signal,
      cf: { cacheTtl: 0 },
    });
    const body = await res.text();
    const ok = res.status === 200 && /"status"\s*:\s*"(ok|ready)"/.test(body);
    console.log(
      `${new Date().toISOString()} ${env.HEALTH_URL} -> HTTP ${res.status}` +
        (ok ? ' ok' : ` body: ${body.slice(0, 200)}`)
    );
    if (!ok) {
      throw new Error(`health check failed: HTTP ${res.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(ping(env));
  },

  // Manual trigger for testing: GET https://<worker-url>/
  async fetch(request, env) {
    try {
      await ping(env);
      return new Response('ping ok\n');
    } catch (err) {
      return new Response(`ping failed: ${err.message}\n`, { status: 502 });
    }
  },
};
