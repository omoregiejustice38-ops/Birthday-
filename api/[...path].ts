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

export default app;
