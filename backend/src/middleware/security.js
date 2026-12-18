const buckets = new Map();
const MAX_BUCKETS = 10000;

export function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.ip || req.socket?.remoteAddress || 'unknown';
}

function pruneExpired(now) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [k, entry] of buckets.entries()) {
    if (entry.resetAt <= now) buckets.delete(k);
  }
}

/**
 * In-memory sliding-window rate limiter (zero external dependencies).
 */
export function createRateLimiter({ windowMs, max, keyFn, message }) {
  return (req, res, next) => {
    const now = Date.now();
    pruneExpired(now);

    const key = keyFn ? keyFn(req) : getClientIp(req);
    let entry = buckets.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: message || 'Too many requests. Please try again later.',
      });
    }

    next();
  };
}

export const generalApiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyFn: (req) => `api:${getClientIp(req)}`,
  message: 'Too many requests. Please slow down and try again shortly.',
});

export const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyFn: (req) => {
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
    return `auth:${getClientIp(req)}:${email}`;
  },
  message: 'Too many authentication attempts. Please wait 15 minutes and try again.',
});

export const adminAuthLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  keyFn: (req) => `admin-auth:${getClientIp(req)}`,
  message: 'Too many admin sign-in attempts. Please wait 15 minutes and try again.',
});

export const adminApiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyFn: (req) => `admin-api:${getClientIp(req)}`,
  message: 'Too many admin requests. Please slow down.',
});

/**
 * Blocks non-JSON bodies on state-changing routes to prevent form-based CSRF.
 */
export function requireJsonContentType(req, res, next) {
  if (!['POST', 'PATCH', 'PUT'].includes(req.method)) return next();
  const len = Number(req.headers['content-length'] || 0);
  if (len === 0 && !req.headers['transfer-encoding']) return next();
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return res.status(415).json({ error: 'Content-Type must be application/json' });
  }
  next();
}

/**
 * Sets defensive HTTP security headers on all API responses.
 */
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-DNS-Prefetch-Control', 'off');

  if (process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (
    req.path.startsWith('/api/auth') ||
    req.path.startsWith('/api/admin') ||
    req.path.startsWith('/api/whatsapp')
  ) {
    res.setHeader('Cache-Control', 'no-store');
  }

  next();
}

export function securityAudit(event, details = {}) {
  console.warn(`[SECURITY] ${event}`, JSON.stringify(details));
}
