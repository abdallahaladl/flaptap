import { NextFunction, Request, RequestHandler, Response } from 'express';

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Other sites that may call the API, from CORS_ORIGIN. Empty by default: only Flaptap itself. */
export function allowedOrigins(setting = process.env.CORS_ORIGIN): string[] {
  return (setting || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
}

/** A listed site may use the account; "*" opens the API to anyone, but never with the learner's cookie. */
export function corsOptions(origins = allowedOrigins()) {
  const anyone = origins.includes('*');
  return {
    origin: anyone ? '*' : origins.length ? origins : false,
    credentials: !anyone,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: ['Content-Type', 'Authorization', 'x-guest-token'],
  };
}

/** Refuses a change that a page from another site asks for with the learner's cookie. */
export function sameOriginChanges(origins = allowedOrigins()): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (READ_ONLY.has(req.method) || !req.path.startsWith('/api/')) return next();
    const origin = req.headers.origin;
    if (origin ? isOwnOrigin(req, origin) || origins.includes(origin) : req.headers['sec-fetch-site'] !== 'cross-site') {
      return next();
    }
    return res.status(403).json({ statusCode: 403, code: 'foreign_origin', message: 'This request came from another site.' });
  };
}

function isOwnOrigin(req: Request, origin: string): boolean {
  const hosts = [req.headers.host, req.headers['x-forwarded-host']].map(String);
  try {
    return hosts.includes(new URL(origin).host);
  } catch {
    return false;
  }
}

/** `nonce` belongs to the page being sent; only its own inline scripts run. */
export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://www.youtube.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob:",
    // The player reads a video's title and channel from YouTube itself.
    "connect-src 'self' https://www.youtube.com",
    "font-src 'self' data:",
    'frame-src https://www.youtube.com https://www.youtube-nocookie.com',
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

export function securityHeaders(): RequestHandler {
  return (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  };
}
