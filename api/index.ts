import 'dotenv/config';
import express from 'express';
import { verifySupabaseConnection } from '../server/supabaseClient.ts';
import { createRsvpRouter } from '../server/routes/rsvpRoutes.ts';
import { createAdminRouter } from '../server/routes/adminRoutes.ts';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));

app.get('/api/health/supabase', async (_req, res) => {
  const report = await verifySupabaseConnection();
  res.status(report.connected ? 200 : 503).json(report);
});

app.use('/api/rsvp', createRsvpRouter());
app.use('/api/admin', createAdminRouter());

// The original API path is carried through vercel.json's rewrite because
// non-Next.js Vercel functions do not support catch-all filename routing.
export default function handler(req: any, res: any) {
  const requestUrl = new URL(req.url || '/', 'http://vercel.internal');
  const originalApiPath = requestUrl.searchParams.get('path');

  if (originalApiPath) {
    requestUrl.searchParams.delete('path');
    const remainingQuery = requestUrl.searchParams.toString();
    const cleanApiPath = originalApiPath.split('/').filter(Boolean).join('/');
    req.url = `/api/${cleanApiPath}${remainingQuery ? `?${remainingQuery}` : ''}`;
  }

  return app(req, res);
}
