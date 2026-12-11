import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifySupabaseConnection } from './server/supabaseClient.ts';
import { createRsvpRouter } from './server/routes/rsvpRoutes.ts';
import { createAdminRouter } from './server/routes/adminRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  // Server-side Supabase connection verification route (never exposes secrets)
  app.get('/api/health/supabase', async (_req, res) => {
    const report = await verifySupabaseConnection();
    res.status(report.connected ? 200 : 503).json(report);
  });

  app.use('/api/rsvp', createRsvpRouter());
  app.use('/api/admin', createAdminRouter());

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on port ${port}`);
  });
}

void startServer();
