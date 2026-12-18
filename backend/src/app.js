import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.js';
import bizRoutes from './routes/biz.js';
import adminRoutes from './routes/admin.js';
import whatsappRoutes from './routes/whatsapp.js';
import {
  adminApiLimiter,
  generalApiLimiter,
  requireJsonContentType,
  securityHeaders,
} from './middleware/security.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

export function isOriginAllowed(origin) {
  if (!origin) return false;

  const configured = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (configured.includes('*')) return true;
  if (configured.includes(origin)) return true;

  if (process.env.APP_URL && origin === process.env.APP_URL.trim().replace(/\/+$/, '')) {
    return true;
  }

  // If CORS_ORIGIN is not explicitly locked down, allow localhost and *.vercel.app frontends
  if (!configured.length) {
    try {
      const u = new URL(origin);
      if (
        u.hostname === 'localhost' ||
        u.hostname === '127.0.0.1' ||
        u.hostname.endsWith('.vercel.app')
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

app.use(securityHeaders);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    if (!isOriginAllowed(origin)) {
      if (req.method === 'OPTIONS' || STATE_CHANGING_METHODS.has(req.method)) {
        return res.status(403).json({ error: 'Origin not allowed' });
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Refresh-Token');
      res.setHeader('Access-Control-Expose-Headers', 'X-New-Access-Token, X-New-Refresh-Token');
    }
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use('/api', requireJsonContentType);
app.use(
  express.json({
    limit: '100kb',
    verify: (req, _res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith('/api/whatsapp/webhook')) {
        req.rawBody = buf;
      }
    },
  })
);
app.use(cookieParser());
app.use('/api', generalApiLimiter);

app.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'BizFlow API',
    health: '/api/health',
  });
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    supabaseConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
    databaseConfigured: Boolean(process.env.DATABASE_URL),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminApiLimiter, adminRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api', bizRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload too large' });
  }
  console.error('[BizFlow] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;
