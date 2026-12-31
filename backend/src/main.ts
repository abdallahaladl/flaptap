import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';
import * as express from 'express';
import * as os from 'os';
import { randomBytes } from 'crypto';
import { loadEnvironment } from './core/config/env';
import { isCurrentAssetVersion, renderFrontendPage } from './core/config/frontend-assets';
import { FRONTEND_DIR, forwardAddress, resolveFrontendEntryFile, routes } from './core/config/frontend-routes';
import { createCompressionMiddleware } from './core/http/compression';
import { contentSecurityPolicy, corsOptions, sameOriginChanges, securityHeaders } from './core/http/security';

loadEnvironment();

function getLanIp(): string {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

async function bootstrap() {
  const logger = new Logger('Flaptap');
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.enableShutdownHooks();

  const expressApp = app.getHttpAdapter().getInstance();
  // Only a proxy on this machine or network may say who the visitor is.
  expressApp.set('trust proxy', 'loopback, linklocal, uniquelocal');
  expressApp.disable('x-powered-by');

  app.enableCors(corsOptions());
  app.use(securityHeaders());
  app.use(sameOriginChanges());
  app.use(createCompressionMiddleware());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  const port = parseInt(process.env.PORT || '3333', 10);

  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/')) {
      return next();
    }
    const entryFile = resolveFrontendEntryFile(req.path);
    if (!entryFile) {
      return next();
    }
    const movedTo = forwardAddress(req.path, new URLSearchParams(req.originalUrl.split('?')[1] || ''));
    if (movedTo) {
      return res.redirect(302, movedTo);
    }
    const nonce = randomBytes(16).toString('base64');
    res.setHeader('Content-Security-Policy', contentSecurityPolicy(nonce));
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    return res.type('html').send(renderFrontendPage(FRONTEND_DIR, entryFile, { nonce, section: routes.resolve(req.path)?.section }));
  });

  app.use(
    express.static(FRONTEND_DIR, {
      index: false,
      maxAge: 0,
      etag: true,
      // Some pages share their name with a script folder; the page address must not gain a slash.
      redirect: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('manifest.json') || filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
        } else if (filePath.endsWith('sw.js')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Service-Worker-Allowed', '/');
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else if (filePath.endsWith('.png') || filePath.endsWith('.svg')) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        } else if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
          const version = (res.req as express.Request).query.v;
          res.setHeader(
            'Cache-Control',
            isCurrentAssetVersion(filePath, version)
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=0, must-revalidate',
          );
        } else if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
      },
    }),
  );

  const host = process.env.HOST || '0.0.0.0';
  await app.listen(port, host);
  logger.log(`🚀 Flaptap online: http://localhost:${port} (Same Wi-Fi LAN: http://${getLanIp()}:${port})`);
  logger.log('🧠 AI engines: choose and configure at /ai-engines');

  const shutdown = async (signal: string) => {
    logger.log(`${signal} received: closing Flaptap cleanly...`);
    try {
      await app.close();
      logger.log('Flaptap shutdown complete.');
      process.exit(0);
    } catch (err) {
      logger.error('Error during shutdown', err);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap();
