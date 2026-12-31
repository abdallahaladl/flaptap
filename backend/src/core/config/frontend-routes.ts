import * as path from 'path';

export interface ResolvedRoute {
  section: string;
  view: string;
  id: string;
  /** The canonical address of the page. */
  path: string;
}

interface RouteRegistry {
  resolve(pathname: string): ResolvedRoute | null;
  sectionFor(name: string): string | null;
  buildPath(section: string, view?: string, id?: string): string;
  isStudio(pathname: string): boolean;
  navSectionOf(section: string): string;
}

export const FRONTEND_DIR = path.resolve(__dirname, '../../../../frontend');

/** The browser and the server read the same file, so they can never disagree about an address. */
export const routes: RouteRegistry = require(path.join(FRONTEND_DIR, 'shell', 'routes.js'));

const cleanPath = (pathname: string) => (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';

export function isWorkspacePagePath(pathname: string): boolean {
  return Boolean(routes.resolve(pathname));
}

export function resolveFrontendEntryFile(pathname: string): 'index.html' | 'studio.html' | null {
  if (routes.isStudio(pathname)) return 'studio.html';
  return isWorkspacePagePath(pathname) ? 'index.html' : null;
}

/** Where an old address lives now, or null when the address is already the right one. */
export function forwardAddress(pathname: string, query: URLSearchParams): string | null {
  const route = routes.resolve(pathname);
  if (!route) return null;
  let target = route.path;
  // Links from the first version: /?section=vocabulary
  const oldSection = route.section === 'home' && query.has('section') ? routes.sectionFor(query.get('section') || '') : null;
  if (oldSection) {
    target = routes.buildPath(oldSection, query.get('view') || '', query.get('note') || '');
    for (const key of ['section', 'view', 'note']) query.delete(key);
  }
  if (target === cleanPath(pathname) && !oldSection) return null;
  const rest = query.toString();
  return rest ? `${target}?${rest}` : target;
}
