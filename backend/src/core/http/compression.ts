import * as express from 'express';
import * as zlib from 'zlib';

/** Compresses text answers; streams and byte ranges pass through untouched. */
export function createCompressionMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    if (req.method === 'HEAD' || req.headers.range || req.path.includes('stream')) {
      return next();
    }
    const accept = String(req.headers['accept-encoding'] || '').toLowerCase();
    const useBr = accept.includes('br') && typeof zlib.createBrotliCompress === 'function';
    const useGzip = !useBr && accept.includes('gzip');
    if (!useBr && !useGzip) {
      return next();
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    let decided = false;
    let comp: zlib.BrotliCompress | zlib.Gzip | null = null;
    let endCallback: (() => void) | undefined;

    const initCompressor = (): boolean => {
      if (decided) return Boolean(comp);
      decided = true;

      if (res.statusCode < 200 || res.statusCode >= 300 || res.statusCode === 204) {
        return false;
      }
      if (res.getHeader('Content-Encoding')) {
        return false;
      }
      const ct = String(res.getHeader('Content-Type') || '');
      if (
        !/^(text\/(html|css|plain|xml|csv)|application\/(javascript|json|manifest\+json)|image\/svg\+xml)/i.test(ct) ||
        /text\/event-stream/i.test(ct)
      ) {
        return false;
      }
      const contentLen = Number(res.getHeader('Content-Length') || 0);
      if (contentLen > 0 && contentLen < 860) {
        return false;
      }

      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', useBr ? 'br' : 'gzip');
      const vary = String(res.getHeader('Vary') || '');
      if (!/accept-encoding/i.test(vary)) {
        res.setHeader('Vary', vary ? `${vary}, Accept-Encoding` : 'Accept-Encoding');
      }

      comp = useBr
        ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
        : zlib.createGzip({ level: 6 });

      comp.on('data', (c: Buffer) => {
        origWrite(c);
      });
      comp.on('drain', () => {
        res.emit('drain');
      });
      comp.on('end', () => {
        if (endCallback) {
          origEnd(endCallback);
        } else {
          origEnd();
        }
      });
      comp.on('error', () => {
        try {
          origEnd();
        } catch {}
      });
      res.once('close', () => {
        if (comp && !res.writableEnded) {
          try {
            comp.destroy();
          } catch {}
        }
      });
      return true;
    };

    res.write = ((chunk: any, encoding?: any, cb?: any): boolean => {
      if (!decided) {
        initCompressor();
      }
      if (comp) {
        return comp.write(chunk, encoding, cb);
      }
      return origWrite(chunk, encoding, cb);
    }) as any;

    res.end = ((chunk?: any, encoding?: any, cb?: any): any => {
      let actualChunk = chunk;
      let actualEnc = encoding;
      let actualCb = cb;
      if (typeof actualChunk === 'function') {
        actualCb = actualChunk;
        actualChunk = undefined;
        actualEnc = undefined;
      } else if (typeof actualEnc === 'function') {
        actualCb = actualEnc;
        actualEnc = undefined;
      }

      if (!decided) {
        const byteLen = actualChunk
          ? Buffer.isBuffer(actualChunk)
            ? actualChunk.length
            : Buffer.byteLength(String(actualChunk), actualEnc || 'utf8')
          : 0;
        if (!actualChunk || byteLen < 860) {
          decided = true;
          return origEnd(chunk, encoding, cb);
        }
        initCompressor();
      }

      if (comp) {
        endCallback = typeof actualCb === 'function' ? actualCb : undefined;
        if (actualChunk !== undefined) {
          comp.end(actualChunk, actualEnc);
        } else {
          comp.end();
        }
        return res;
      }
      return origEnd(chunk, encoding, cb);
    }) as any;

    next();
  };
}
