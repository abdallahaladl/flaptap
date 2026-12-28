import { execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AiEngineError } from './ai-engines.types';

export const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

/** Settings that must reach a program for it to work behind a proxy or custom certificates. */
const PASS_THROUGH = [
  'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'TZ', 'LANG', 'LC_ALL',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy',
  'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME',
];

function searchPath(): string[] {
  const home = os.homedir();
  return [
    ...new Set([
      path.join(home, '.local', 'bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      // Where `npm install -g` puts programs for the Node that runs this server.
      path.dirname(process.execPath),
      path.join(home, '.npm-global', 'bin'),
      path.join(home, '.bun', 'bin'),
      path.join(home, '.opencode', 'bin'),
      ...(process.env.PATH || '').split(path.delimiter).filter(Boolean),
      '/usr/bin',
      '/bin',
    ]),
  ];
}

/**
 * A small, explicit environment. Agents read many variables that silently change their account,
 * their model or their server, so nothing is inherited by accident.
 */
export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { LANG: 'en_US.UTF-8', PATH: searchPath().join(path.delimiter), NO_COLOR: '1' };
  for (const key of PASS_THROUGH) if (process.env[key]) env[key] = process.env[key];
  return { ...env, ...extra };
}

export function findOnPath(name: string): string[] {
  return searchPath()
    .map((dir) => path.join(dir, name))
    .filter((file) => {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch {
        return false;
      }
    });
}

/** Expands one `*` per path segment, newest version first. */
export function expandGlob(pattern: string): string[] {
  let found = [''];
  for (const segment of pattern.split('/').filter(Boolean)) {
    const next: string[] = [];
    for (const base of found) {
      if (!segment.includes('*')) {
        next.push(`${base}/${segment}`);
        continue;
      }
      const re = new RegExp(`^${segment.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      try {
        next.push(...fs.readdirSync(base || '/').filter((f) => re.test(f)).map((f) => `${base}/${f}`));
      } catch {
        // Folder missing or unreadable
      }
    }
    found = next;
  }
  return found
    .filter((f) => fs.existsSync(f))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}

export interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Short utility command such as `--version`. Never throws. */
export function runQuick(bin: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs = 15_000, cwd?: string): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(
      bin,
      args,
      { env, cwd, timeout: timeoutMs, maxBuffer: 24 * 1024 * 1024, killSignal: 'SIGKILL' },
      (err: any, stdout, stderr) =>
        resolve({
          code: err ? (typeof err.code === 'number' ? err.code : null) : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || '') || (err && typeof err.code !== 'number' ? String(err.message) : ''),
        }),
    );
    child.stdin?.end();
  });
}

export interface StreamOptions {
  name: string;
  env: NodeJS.ProcessEnv;
  cwd: string;
  stdin: string;
  timeoutMs: number;
  signal?: AbortSignal;
  onLine: (line: string) => void;
}

/** Runs an agent, feeding the prompt through stdin and reading its answer line by line. */
export function runStreaming(bin: string, args: string[], opts: StreamOptions): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new AiEngineError('Request cancelled.', 'cancelled'));
      return;
    }
    const child = spawn(bin, args, { cwd: opts.cwd, env: opts.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let settled = false;
    let buffer = '';
    let stdout = '';
    let stderr = '';

    const stop = () => {
      child.kill('SIGTERM');
      const force = setTimeout(() => child.kill('SIGKILL'), 1500);
      child.once('close', () => clearTimeout(force));
    };
    const finish = (done: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      clearTimeout(hardStop);
      opts.signal?.removeEventListener('abort', onAbort);
      done();
    };
    const onAbort = () => {
      stop();
      finish(() => reject(new AiEngineError('Request cancelled.', 'cancelled')));
    };
    const onExpire = () => {
      stop();
      finish(() =>
        reject(new AiEngineError(`${opts.name} did not answer within ${Math.round(opts.timeoutMs / 1000)} seconds.`, 'timeout')),
      );
    };
    let idle = setTimeout(onExpire, opts.timeoutMs);
    const hardStop = setTimeout(onExpire, Math.max(600_000, opts.timeoutMs * 3));
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    const decoder = new TextDecoder();
    const readLine = (line: string) => {
      if (!line.trim()) return;
      try {
        opts.onLine(line);
      } catch (err) {
        stop();
        finish(() => reject(err));
      }
    };
    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return;
      clearTimeout(idle);
      idle = setTimeout(onExpire, opts.timeoutMs);
      // A character can be split across chunks, which matters for Arabic text.
      const text = decoder.decode(chunk, { stream: true });
      stdout = `${stdout}${text}`.slice(-200_000);
      buffer += text;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) readLine(line);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-20_000);
    });
    child.on('error', (err) => finish(() => reject(new AiEngineError(`${opts.name} could not start: ${err.message}`, 'unavailable'))));
    child.on('close', (code) => {
      if (settled) return;
      readLine(buffer);
      finish(() => resolve({ code, stdout, stderr: stderr.replace(ANSI, '') }));
    });
    // The program may exit before reading everything; its exit code tells the story.
    child.stdin.on('error', () => undefined);
    child.stdin.end(opts.stdin);
  });
}

/** Caps how many copies of one agent run together, so a batch cannot swamp the computer. */
export class Gate {
  private running = 0;
  private readonly waiting: Array<() => void> = [];

  async run<T>(limit: number, signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
    if (this.running >= Math.max(1, limit)) {
      await new Promise<void>((resolve, reject) => {
        const go = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        const onAbort = () => {
          const at = this.waiting.indexOf(go);
          if (at >= 0) this.waiting.splice(at, 1);
          reject(new AiEngineError('Request cancelled.', 'cancelled'));
        };
        this.waiting.push(go);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    } else {
      this.running += 1;
    }
    try {
      return await task();
    } finally {
      // Hand the slot straight to the next in line instead of freeing it.
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}
