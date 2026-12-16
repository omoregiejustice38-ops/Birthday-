import { verifySupabaseConnection } from './server/supabaseClient.ts';
import { createRsvpRouter } from './server/routes/rsvpRoutes.ts';
import { createAdminRouter } from './server/routes/adminRoutes.ts';

const rsvpRouter = createRsvpRouter();
const adminRouter = createAdminRouter();

async function parseJsonBody(request: Request): Promise<{ body: unknown; error?: string }> {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method.toUpperCase())) {
    return { body: undefined };
  }
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) return { body: undefined };
  const raw = await request.text();
  if (!raw) return { body: {} };
  if (raw.length > 32 * 1024) return { body: undefined, error: 'Request body exceeds the 32 KB limit.' };
  try {
    return { body: JSON.parse(raw) };
  } catch {
    return { body: undefined, error: 'Malformed JSON request body.' };
  }
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request: Request, env: { ASSETS: { fetch(request: Request): Promise<Response> } }): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/health/supabase') {
      try {
        const report = await verifySupabaseConnection();
        return json(report, report.connected ? 200 : 503);
      } catch {
        return json({ configured: false, connected: false, error: 'Supabase health check failed.' }, 503);
      }
    }

    if (url.pathname.startsWith('/api/rsvp/') || url.pathname === '/api/rsvp') {
      const parsed = await parseJsonBody(request);
      if (parsed.error) return json({ ok: false, error: parsed.error }, 400);
      const response = await rsvpRouter.fetch(request, '/api/rsvp', parsed.body);
      return response.toResponse();
    }

    if (url.pathname.startsWith('/api/admin/') || url.pathname === '/api/admin') {
      const parsed = await parseJsonBody(request);
      if (parsed.error) return json({ ok: false, error: parsed.error }, 400);
      const response = await adminRouter.fetch(request, '/api/admin', parsed.body);
      return response.toResponse();
    }

    return env.ASSETS.fetch(request);
  },
};
