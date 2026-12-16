import http from 'node:http';
import express from 'express';
import { httpServerHandler } from 'cloudflare:node';
import { verifySupabaseConnection } from './server/supabaseClient.ts';
import { createRsvpRouter } from './server/routes/rsvpRoutes.ts';
import { createAdminRouter } from './server/routes/adminRoutes.ts';

// The same Express routers and service layer used by the existing Vercel app.
// Cloudflare's Node.js HTTP bridge adapts this server to the Workers request model.
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));

app.get('/api/health/supabase', async (_req, res) => {
  const report = await verifySupabaseConnection();
  res.status(report.connected ? 200 : 503).json(report);
});

app.use('/api/rsvp', createRsvpRouter());
app.use('/api/admin', createAdminRouter());

const server = http.createServer(app);
server.listen(8787);

export default httpServerHandler({ port: 8787 });
