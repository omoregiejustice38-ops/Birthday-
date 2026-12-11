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

  // Optional HTTP Basic Auth gate for the non-production preview deployment.
  // The health endpoint stays reachable by the hosting provider.
  const previewKey = process.env.PREVIEW_ACCESS_KEY?.trim();
  app.use((req, res, next) => {
    if (!previewKey || req.path === '/api/health/supabase') {
      next();
      return;
    }
    const header = req.headers.authorization ?? '';
    const encoded = header.startsWith('Basic ') ? header.slice(6) : '';
    let credentials = '';
    try { credentials = Buffer.from(encoded, 'base64').toString('utf8'); } catch { credentials = ''; }
    const separator = credentials.indexOf(':');
    const username = separator >= 0 ? credentials.slice(0, separator) : '';
    const password = separator >= 0 ? credentials.slice(separator + 1) : '';
    if (username === 'preview' && password === previewKey) {
      next();
      return;
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="Forever Queen Preview", charset="UTF-8"');
    res.status(401).send('Preview access is restricted.');
  });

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
      if (fs.existsSync(indexPath)) res.sendFile(indexPath);
      else res.status(404).send('Build output not found.');
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => console.log(`Server listening on port ${port}`));
}

void startServer();
