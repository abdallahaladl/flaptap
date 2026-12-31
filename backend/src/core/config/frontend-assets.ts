import * as fs from 'fs';
import * as path from 'path';

const LOCAL_ASSET = /\b(src|href)="(\/[\w./-]+\.(?:js|css))"/g;
const INLINE_SCRIPT = /<script>/g;
const INCLUDE = /<!-- include ([\w./-]+\.html) -->/g;
const FEATURE_FILES = /<template data-feature="([\w\s-]+)">([\s\S]*?)<\/template>/g;
const STYLESHEET = /\s*<link rel="stylesheet"[^>]*>/g;
/** Always the last stylesheet of a page; a feature's own styles go before it. */
const LAST_STYLESHEET = '<link rel="stylesheet" href="/adaptive.css"';

export interface PageOptions {
  /** Marks the page's own inline scripts as allowed to run. */
  nonce?: string;
  /** The feature being opened. Its files are part of the page; every other feature loads on demand. */
  section?: string;
}

/**
 * Builds a page from its parts. Every local script and stylesheet is stamped with the time
 * it last changed: a stamped address never changes its content, so the browser keeps the
 * file and asks again only after an edit. The page itself is always checked.
 */
export function renderFrontendPage(frontendPath: string, entryFile: string, { nonce = '', section = '' }: PageOptions = {}): string {
  const read = (file: string) => fs.readFileSync(path.join(frontendPath, file), 'utf8');
  let page = read(entryFile).replace(INCLUDE, (_, file: string) => read(file).trimEnd());
  if (section) page = unpackFeature(page, section);
  if (nonce) page = page.replace(INLINE_SCRIPT, `<script nonce="${nonce}">`);
  return page.replace(LOCAL_ASSET, (whole, attribute: string, asset: string) => {
    const stamp = assetStamp(path.join(frontendPath, asset));
    return stamp ? `${attribute}="${asset}?v=${stamp}"` : whole;
  });
}

function unpackFeature(page: string, section: string): string {
  let styles = '';
  const unpacked = page.replace(FEATURE_FILES, (whole, names: string, files: string) => {
    if (!names.split(/\s+/).includes(section)) return whole;
    styles += (files.match(STYLESHEET) || []).join('');
    return files.replace(STYLESHEET, '').trim();
  });
  return styles ? unpacked.replace(LAST_STYLESHEET, `${styles.trim()}\n  ${LAST_STYLESHEET}`) : unpacked;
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
