import * as fs from 'fs';
import * as path from 'path';

const LOCAL_ASSET = /\b(src|href)="(\/[\w./-]+\.(?:js|css))"/g;

/**
 * Stamps every local script and stylesheet in a page with the time it last changed.
 * A stamped address never changes its content, so the browser keeps the file and
 * asks again only after an edit. The page itself is always checked.
 */
export function renderFrontendPage(frontendPath: string, entryFile: string): string {
  const html = fs.readFileSync(path.join(frontendPath, entryFile), 'utf8');
  return html.replace(LOCAL_ASSET, (whole, attribute: string, asset: string) => {
    const stamp = assetStamp(path.join(frontendPath, asset));
    return stamp ? `${attribute}="${asset}?v=${stamp}"` : whole;
  });
}

/** True when a request names the version of the file that is on disk now. */
export function isCurrentAssetVersion(filePath: string, version: unknown): boolean {
  return typeof version === 'string' && version !== '' && version === assetStamp(filePath);
}

function assetStamp(filePath: string): string {
  try {
    return Math.floor(fs.statSync(filePath).mtimeMs).toString(36);
  } catch {
    return '';
  }
}
