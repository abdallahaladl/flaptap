import * as dns from 'dns';
import * as net from 'net';
import { AiEngineError, AiErrorCode } from './ai-engines.types';

const BLOCKED_HOSTS = new Set(['metadata.google.internal', 'metadata.goog', 'metadata']);

type AddressKind = 'public' | 'private' | 'blocked';

/** Sorts an IP into public, private (needs consent from this computer), or never reachable. */
export function classifyAddress(ip: string): AddressKind {
  const addr = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return classifyAddress(mapped[1]);
  // The same IPv4 address in hexadecimal form, which is how URL() rewrites it.
  const mappedHex = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return classifyAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }

  if (net.isIPv4(addr)) {
    const [a, b] = addr.split('.').map(Number);
    if (a === 169 && b === 254) return 'blocked';
    if (a === 0 || a >= 224) return 'blocked';
    if (a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) return 'private';
    if (a === 100 && b >= 64 && b <= 127) return 'private';
    return 'public';
  }
  if (net.isIPv6(addr)) {
    if (addr === '::') return 'blocked';
    if (addr === '::1') return 'private';
    if (/^fe[89ab]/.test(addr)) return 'blocked';
    if (/^f[cd]/.test(addr)) return 'private';
    if (/^ff/.test(addr)) return 'blocked';
    return 'public';
  }
  return 'blocked';
}

function hostOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

/** Checks the text of a link only. `assertReachable` checks where the name really points. */
export function normalizeBaseUrl(raw: string, allowPrivate: boolean): string {
  let url: URL;
  try {
    url = new URL(String(raw || '').trim());
  } catch {
    throw new AiEngineError('That is not a complete link. Example: https://api.example.com/v1', 'bad_request');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new AiEngineError('The link must start with https:// or http://.', 'bad_request');
  }
  if (url.username || url.password) {
    throw new AiEngineError('Put the key in the key field, not inside the link.', 'bad_request');
  }
  const host = hostOf(url);
  const literal = net.isIP(host) ? classifyAddress(host) : null;
  const named = host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local');
  if (BLOCKED_HOSTS.has(host) || literal === 'blocked') {
    throw new AiEngineError('That address cannot be used as an AI link.', 'bad_request');
  }
  const isPrivate = literal === 'private' || named;
  if (isPrivate && !allowPrivate) {
    throw new AiEngineError(
      'Links to this computer or the local network can only be added from the computer that runs Flaptap.',
      'bad_request',
    );
  }
  if (url.protocol === 'http:' && !isPrivate) {
    throw new AiEngineError('This link would send your key unencrypted. Use https:// instead.', 'bad_request');
  }
  url.hash = '';
  url.search = '';
  return url.toString().replace(/\/+$/, '');
}

/** Resolves the host before every call, so a public name cannot be pointed at a private machine. */
export async function assertReachable(rawUrl: string, allowPrivate: boolean): Promise<void> {
  const host = hostOf(new URL(rawUrl));
  let addresses: string[];
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = (await dns.promises.lookup(host, { all: true })).map((a) => a.address);
    } catch {
      throw new AiEngineError(`No server was found at ${host}. Check the link for a typing mistake.`, 'network');
    }
  }
  for (const address of addresses) {
    const kind = classifyAddress(address);
    if (kind === 'blocked' || (kind === 'private' && !allowPrivate)) {
      throw new AiEngineError('That address cannot be used as an AI link.', 'bad_request');
    }
  }
}

export interface SafeFetchInit {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  allowPrivate: boolean;
}

/** Never follows a redirect: it could carry the key to another host. */
export async function safeFetch(url: string, init: SafeFetchInit): Promise<Response> {
  await assertReachable(url, init.allowPrivate);
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method || 'GET',
      headers: init.headers,
      body: init.body,
      signal: init.signal,
      redirect: 'manual',
    });
  } catch (err: any) {
    if (init.signal?.aborted) {
      if (init.signal.reason?.name !== 'TimeoutError') throw err;
      throw new AiEngineError(`${new URL(url).host} did not answer in time.`, 'timeout');
    }
    const reason = err?.cause?.code || err?.cause?.message || err?.message || 'connection failed';
    throw new AiEngineError(`Could not reach ${new URL(url).host} (${reason}).`, 'network');
  }
  if (res.status >= 300 && res.status < 400) {
    const target = res.headers.get('location') || '';
    res.body?.cancel().catch(() => {});
    let where = '';
    try {
      where = target ? new URL(target, url).host : '';
    } catch {
      where = '';
    }
    throw new AiEngineError(
      where && where !== new URL(url).host
        ? `This link redirects to ${where}. Use that address instead.`
        : 'This link redirects somewhere else. Use the final API address instead.',
      'bad_request',
      res.status,
    );
  }
  return res;
}

/** Some gateways put the wait inside the error instead of a header. */
function retryAfterInBody(body: string): number {
  const seconds = body.match(/"retry_after(?:_seconds)?"\s*:\s*"?(\d+(?:\.\d+)?)/i);
  return seconds ? Number(seconds[1]) * 1000 : 0;
}

function readRetryAfter(headers: Headers): number {
  const ms = Number(headers.get('retry-after-ms'));
  if (ms > 0) return ms;
  const raw = headers.get('retry-after');
  if (!raw) return 0;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 0;
}

/** Pulls the human sentence out of the many error envelopes providers use. */
export function readErrorText(body: string): string {
  try {
    const json: any = JSON.parse(body);
    const node = Array.isArray(json) ? json[0] : json;
    const err = node?.error ?? node?.errors?.[0] ?? node?.detail ?? node;
    const text =
      typeof err === 'string' ? err : err?.message || err?.msg || err?.detail || node?.message || '';
    if (text) return String(text).slice(0, 400);
  } catch {
    // Plain text or HTML
  }
  const plain = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return plain.slice(0, 240);
}

/** How providers word a missing or wrong key when they do not answer with a plain 401. */
export const KEY_TROUBLE =
  /(incorrect|invalid|missing|no|provide an?|provide your) api[ _-]?key|api[ _-]?key (is )?(not valid|invalid|incorrect|missing|required)|authentication required|auth(entication|orization) failed/i;

export function classifyFailure(status: number, text: string): AiErrorCode {
  const t = text.toLowerCase();
  if (/context.?length|context window|maximum context|too many tokens|prompt is too long|input is too long/.test(t)) {
    return 'context';
  }
  if (/insufficient|quota|billing|credit|subscription.{0,20}(ended|expired|inactive|cancell?ed)|usage ?limit|(usage|session|weekly|monthly|daily|spend(ing)?|budget|key) limit|limit reached|out of funds|payment required|balance|resets? in/.test(t)) {
    if (status !== 401) return 'quota';
  }
  if (status === 402) return 'quota';
  if (status === 401 || status === 403) return 'auth';
  if (KEY_TROUBLE.test(t) || /not logged in|\/login|sign in|unauthori[sz]ed|authentication|invalid api key|invalid x-api-key/.test(t)) return 'auth';
  if (status === 429 || /rate.?limit|too many requests/.test(t)) return 'rate_limit';
  if (status === 404 || /model.*(not found|does not exist|not supported|unknown)|(unknown|invalid) model/.test(t)) return 'model';
  if (status >= 500 || status === 408 || /overloaded|temporarily unavailable/.test(t)) return 'overloaded';
  if (status >= 400) return 'bad_request';
  if (/econnrefused|enotfound|connection refused|network|econnreset|socket/.test(t)) return 'network';
  return 'unknown';
}

const LEAD: Partial<Record<AiErrorCode, string>> = {
  auth: 'rejected the key or sign-in',
  quota: 'has no usage left',
  rate_limit: 'is limiting requests right now',
  overloaded: 'is having trouble right now',
  model: 'does not offer this model',
  context: 'could not fit this much text',
};

export function describeFailure(name: string, code: AiErrorCode, detail: string): string {
  const lead = LEAD[code];
  const clean = detail.trim().replace(/\s+/g, ' ');
  if (!lead) return clean ? `${name}: ${clean}` : `${name} could not answer.`;
  return clean ? `${name} ${lead}. ${clean}` : `${name} ${lead}.`;
}

export async function failureFromResponse(name: string, res: Response): Promise<AiEngineError & { raw: string }> {
  const body = await res.text().catch(() => '');
  const detail = readErrorText(body);
  const code = classifyFailure(res.status, `${detail} ${body.slice(0, 600)}`);
  const err = new AiEngineError(
    describeFailure(name, code, detail || `HTTP ${res.status}`),
    code,
    res.status,
    readRetryAfter(res.headers) || retryAfterInBody(body),
  ) as AiEngineError & { raw: string };
  err.raw = body.slice(0, 4000);
  return err;
}
