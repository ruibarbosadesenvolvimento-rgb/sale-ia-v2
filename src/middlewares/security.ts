import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

const ADMIN_FAILURE_WINDOW_MS = 5 * 60 * 1000;
const ADMIN_FAILURE_LIMIT = 20;
const ADMIN_FAILURE_MAX_KEYS = 10000;
const adminFailures = new Map<string, { count: number; resetAt: number }>();

const RATE_LIMIT_MAX_KEYS = 10000;
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function adminFailureAllowed(ip: string) {
  const now = Date.now();
  const safeIp = String(ip || 'unknown').slice(0, 128);
  const current = adminFailures.get(safeIp);
  if (!current || current.resetAt <= now) {
    if (!current && adminFailures.size >= ADMIN_FAILURE_MAX_KEYS) {
      for (const [key, bucket] of adminFailures) {
        if (bucket.resetAt <= now) adminFailures.delete(key);
      }
      // Fail closed rather than allowing unbounded growth under distributed
      // invalid-key traffic. Existing blocked identities remain protected.
      if (adminFailures.size >= ADMIN_FAILURE_MAX_KEYS) return false;
    }
    adminFailures.set(safeIp, { count: 1, resetAt: now + ADMIN_FAILURE_WINDOW_MS });
    return true;
  }
  if (current.count >= ADMIN_FAILURE_LIMIT) return false;
  current.count += 1;
  return true;
}

function adminFailureClear(ip: string) {
  adminFailures.delete(String(ip || 'unknown').slice(0, 128));
}

function pruneRateLimitBuckets(now: number): boolean {
  if (rateLimitBuckets.size >= RATE_LIMIT_MAX_KEYS) {
    for (const [key, bucket] of rateLimitBuckets) {
      if (bucket.resetAt <= now) rateLimitBuckets.delete(key);
    }
  }
  // Never evict an active identity: doing so lets high-cardinality traffic
  // repeatedly reset other clients' counters and bypass their rate limits.
  return rateLimitBuckets.size < RATE_LIMIT_MAX_KEYS;
}

export function rateLimit(options: {
  name: string;
  windowMs: number;
  limit: number;
  key?: (req: Request) => string;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const identity = options.key ? options.key(req) : req.ip;
    const safeIdentity = String(identity || 'unknown').slice(0, 128);
    const safeName = String(options.name || 'default').slice(0, 80);
    const safeWindow = Number.isFinite(options.windowMs) && options.windowMs > 0 ? Math.min(options.windowMs, 24 * 60 * 60 * 1000) : 60_000;
    const safeLimit = Number.isFinite(options.limit) && options.limit > 0 ? Math.min(Math.floor(options.limit), 100_000) : 100;
    const key = safeName + ':' + safeIdentity;
    let bucket = rateLimitBuckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      if (!pruneRateLimitBuckets(now)) {
        res.setHeader('Retry-After', '60');
        return res.status(503).json({
          success: false,
          error: 'RATE_LIMIT_CAPACITY',
          requestId: (req as Request & { requestId?: string }).requestId,
        });
      }
      bucket = { count: 1, resetAt: now + safeWindow };
      rateLimitBuckets.set(key, bucket);
      return next();
    }

    bucket.count += 1;
    if (bucket.count > safeLimit) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        error: 'RATE_LIMITED',
        requestId: (req as Request & { requestId?: string }).requestId,
      });
    }

    next();
  };
}

export function timingSafeSecret(expected: string | undefined, provided: string | undefined): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export function adminSecretMatches(req: Request): boolean {
  return timingSafeSecret(process.env.SALE_IA_ADMIN_KEY, req.header('x-sale-ia-admin-key')) ||
    timingSafeSecret(process.env.AFFILIATE_ADMIN_KEY, req.header('x-affiliate-admin-key'));
}

export function adminAuthorization(req: Request, res: Response, next: NextFunction) {
  if (!adminFailureAllowed(req.ip)) {
    return res.status(429).json({
      success: false,
      error: 'ADMIN_RATE_LIMITED',
      requestId: (req as any).requestId,
    });
  }
  if (!adminSecretMatches(req)) {
    return res.status(401).json({
      success: false,
      error: 'ADMIN_UNAUTHORIZED',
      requestId: (req as any).requestId,
    });
  }
  adminFailureClear(req.ip);
  next();
}

export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = String(req.header('x-request-id') || '').trim();
  const id = /^[A-Za-z0-9._:-]{1,100}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', id);
  (req as any).requestId = id;
  next();
}
