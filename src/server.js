import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.js';
import bizRoutes from './routes/biz.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const app = express();
const port = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    supabaseConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
    databaseConfigured: Boolean(process.env.DATABASE_URL),
  });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api', bizRoutes);

// Explicitly serve only the public frontend files (never expose .env, src/, or package.json)
const PUBLIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/style.css', 'style.css'],
  ['/script.js', 'script.js'],
  ['/logo.png', 'logo.png'],
]);

for (const [route, filename] of PUBLIC_FILES) {
  app.get(route, (_req, res) => {
    res.sendFile(path.join(rootDir, filename));
  });
}

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

app.listen(port, () => {
  console.log(`BizFlow running at http://localhost:${port}`);
});
