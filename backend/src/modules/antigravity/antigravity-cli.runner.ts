import { Injectable, Logger } from '@nestjs/common';
import { execFile, execFileSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { v4 as uuidv4 } from 'uuid';
import {
  AntigravityAgentInfo,
  AntigravityChatRequest,
  AntigravityChatResponse,
  AntigravityConfig,
  AntigravityFlatModel,
  AntigravityImageAttachment,
  AntigravityMcpServer,
  AntigravityModelFamily,
  AntigravityModelVariant,
  AntigravityPluginInfo,
  AntigravityQuotaItem,
} from './antigravity.types';

const execFileAsync = promisify(execFile);

const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_LABELS: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra',
  max: 'Max',
};
const ORCHESTRATOR_LABELS: Record<string, string> = {
  neon: 'Neon',
  carbon: 'Carbon',
  argon: 'Argon',
  hydrogen: 'Hydrogen',
};
const EFFORT_SUFFIX_RX = /^(.+)-(low|medium|high|xhigh|max)$/i;

export function stripAgentBriefFooter(raw: string): string {
  return String(raw || '')
    .replace(/\n*(?:---\s*\n+)?###\s*⚡\s*(?:Executive\s+)?Brief[\s\S]*$/i, '')
    .trim();
}

export function stripAnsiAndSpinners(raw: string): string {
  return String(raw || '')
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\r/g, '\n');
}

export function isOrchestratorModelSlug(slug: string): boolean {
  return /orchestrator/i.test(String(slug || ''));
}

export function parseAgyModelsOutput(raw: string): {
  families: AntigravityModelFamily[];
  models: AntigravityFlatModel[];
} {
  const cleaned = stripAnsiAndSpinners(raw);
  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/fetching available models/i.test(l) && /^[a-z0-9][a-z0-9._-]+\s+.+/i.test(l));

  const flatModels: AntigravityFlatModel[] = [];
  const familyMap = new Map<string, AntigravityModelFamily>();

  for (const line of lines) {
    const match = /^([a-z0-9][a-z0-9._-]+)\s{2,}(.+)$/i.exec(line) || /^([a-z0-9][a-z0-9._-]+)\s+(.+)$/i.exec(line);
    if (!match) continue;
    const slug = match[1].trim();
    const label = match[2].trim();

    if (isOrchestratorModelSlug(slug) || /orchestrator/i.test(label)) {
      const familyId = 'orchestrator';
      const parenMatch = /\(([^)]+)\)\s*$/.exec(label);
      const tier = parenMatch ? parenMatch[1].trim() : ORCHESTRATOR_LABELS[slug.split('-').pop() || ''] || 'Default';
      const effortKey = tier.toLowerCase();

      flatModels.push({
        slug,
        label,
        familyId,
        familyName: 'Orchestrator',
        category: 'orchestrator',
        effort: effortKey,
      });

      let family = familyMap.get(familyId);
      if (!family) {
        family = {
          id: familyId,
          name: 'Orchestrator',
          category: 'orchestrator',
          supportsEffort: false,
          efforts: [],
          defaultSlug: slug,
          variants: [],
        };
        familyMap.set(familyId, family);
      }
      family.variants.push({
        slug,
        label,
        effort: effortKey,
        tierLabel: tier,
      });
      continue;
    }

    const suffixMatch = EFFORT_SUFFIX_RX.exec(slug);
    const effort = suffixMatch ? suffixMatch[2].toLowerCase() : '';
    const familyId = suffixMatch ? suffixMatch[1] : slug;
    const cleanFamilyName = label.replace(/\s*\((?:Low|Medium|High|XHigh|Extra|Max)\)\s*$/i, '').trim() || familyId;

    flatModels.push({
      slug,
      label,
      familyId,
      familyName: cleanFamilyName,
      category: 'reasoning',
      effort,
    });

    let family = familyMap.get(familyId);
    if (!family) {
      family = {
        id: familyId,
        name: cleanFamilyName,
        category: 'reasoning',
        supportsEffort: Boolean(effort),
        efforts: [],
        defaultSlug: slug,
        variants: [],
      };
      familyMap.set(familyId, family);
    }

    if (effort) {
      family.supportsEffort = true;
      if (!family.efforts.includes(effort)) {
        family.efforts.push(effort);
      }
    }

    family.variants.push({
      slug,
      label,
      effort,
      tierLabel: EFFORT_LABELS[effort] || effort || 'Standard',
    });
  }

  for (const family of familyMap.values()) {
    if (family.category === 'reasoning') {
      family.efforts.sort((a, b) => {
        const ia = EFFORT_ORDER.indexOf(a);
        const ib = EFFORT_ORDER.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
      family.variants.sort((a, b) => {
        const ia = EFFORT_ORDER.indexOf(a.effort);
        const ib = EFFORT_ORDER.indexOf(b.effort);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
      const preferred =
        family.variants.find((v) => v.effort === 'medium') ||
        family.variants.find((v) => v.effort === 'high') ||
        family.variants[0];
      if (preferred) family.defaultSlug = preferred.slug;
    }
  }

  return {
    families: Array.from(familyMap.values()),
    models: flatModels,
  };
}

export function parseAgyUsageOutput(raw: string): AntigravityQuotaItem[] {
  const cleaned = stripAnsiAndSpinners(raw);
  const items: AntigravityQuotaItem[] = [];
  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trim();
    if (!line || /^quota:?$/i.test(line) || /fetching usage/i.test(line)) continue;
    const cols = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (cols.length < 3) continue;
    const category = cols[0];
    const bucket = cols[1];
    const statusText = cols[2];
    const resetAt = cols[3] || '';
    const pctMatch = /(\d+(?:\.\d+)?)\s*%/.exec(statusText);
    const disabled = /disabled/i.test(statusText);
    items.push({
      category,
      bucket,
      remainingPercent: pctMatch ? Number(pctMatch[1]) : null,
      statusText,
      resetAt,
      disabled,
    });
  }
  return items;
}

export function parseAgyMcpListOutput(raw: string): AntigravityMcpServer[] {
  const cleaned = stripAnsiAndSpinners(raw);
  const lines = cleaned.split('\n').map((l) => l.trim()).filter(Boolean);
  const servers: AntigravityMcpServer[] = [];
  for (const line of lines) {
    if (/^NAME\s+TYPE\s+STATUS/i.test(line) || /^no mcp servers/i.test(line)) continue;
    const cols = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (cols.length < 3) continue;
    const [name, type, status, ...rest] = cols;
    servers.push({
      name,
      type,
      status,
      enabled: /^enabled$/i.test(status),
      target: rest.join(' '),
    });
  }
  return servers;
}

export function parseAgyPluginsOutput(raw: string): AntigravityPluginInfo[] {
  const cleaned = stripAnsiAndSpinners(raw);
  const lines = cleaned.split('\n').map((l) => l.trim()).filter(Boolean);
  const plugins: AntigravityPluginInfo[] = [];
  for (const line of lines) {
    if (/^NAME\s+/i.test(line) || /^no plugins installed/i.test(line)) continue;
    const cols = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (cols.length === 0) continue;
    const name = cols[0];
    const version = cols[1] || '';
    const status = cols[2] || 'enabled';
    const description = cols.slice(3).join(' ');
    plugins.push({
      name,
      version,
      status,
      enabled: !/disabled/i.test(status),
      description,
    });
  }
  return plugins;
}

export function parseAgyAgentsOutput(raw: string): AntigravityAgentInfo[] {
  const cleaned = stripAnsiAndSpinners(raw);
  const lines = cleaned.split('\n').map((l) => l.trim()).filter(Boolean);
  const agents: AntigravityAgentInfo[] = [];
  for (const line of lines) {
    if (/^NAME\s+/i.test(line) || /^no (?:custom )?agents/i.test(line)) continue;
    const cols = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (cols.length === 0) continue;
    if (cols.length === 1) {
      agents.push({ name: cols[0], description: '', scope: 'user' });
    } else if (cols.length === 2) {
      agents.push({ name: cols[0], description: cols[1], scope: 'user' });
    } else {
      agents.push({ name: cols[0], scope: cols[1], description: cols.slice(2).join(' ') });
    }
  }
  return agents;
}

export function resolveEffectiveModelAndEffort(
  configuredModel: string,
  configuredEffort: string,
): { model?: string; effort?: string } {
  const model = String(configuredModel || '').trim();
  const effort = String(configuredEffort || '').trim().toLowerCase();

  if (!model) {
    return effort ? { effort } : {};
  }

  if (isOrchestratorModelSlug(model)) {
    return { model };
  }

  const suffixMatch = EFFORT_SUFFIX_RX.exec(model);
  if (suffixMatch) {
    const base = suffixMatch[1];
    const modelEffort = suffixMatch[2].toLowerCase();
    if (!effort || effort === modelEffort) {
      return { model };
    }
    return { model: `${base}-${effort}` };
  }

  return effort ? { model, effort } : { model };
}

export function parseNdjsonStreamLine(line: string): {
  type: 'init' | 'delta' | 'result' | 'other';
  textDelta?: string;
  result?: any;
} | null {
  const trimmed = String(line || '').trim();
  if (!trimmed || !trimmed.startsWith('{')) return null;
  try {
    const evt = JSON.parse(trimmed);
    if (evt?.event === 'init') {
      return { type: 'init' };
    }
    if (
      evt?.event === 'step_update' &&
      evt?.step_update?.step_type === 'agent_response' &&
      typeof evt?.step_update?.text_delta === 'string'
    ) {
      return { type: 'delta', textDelta: evt.step_update.text_delta };
    }
    if (evt?.event === 'result' && evt?.result) {
      return { type: 'result', result: evt.result };
    }
    return { type: 'other' };
  } catch {
    return null;
  }
}

@Injectable()
export class AntigravityCliRunner {
  private readonly logger = new Logger(AntigravityCliRunner.name);
  private readonly runtimeDir = path.resolve(__dirname, '../../../../data/antigravity-runtime');
  private cachedBinaryPath: string | null = null;

  constructor() {
    this.ensureRuntimeDir();
  }

  getRuntimeDir(): string {
    this.ensureRuntimeDir();
    return this.runtimeDir;
  }

  private ensureRuntimeDir(): void {
    try {
      fs.mkdirSync(this.runtimeDir, { recursive: true });
    } catch {
      // Ignore if read-only in constrained test env
    }
  }

  resolveBinaryPath(forceRefresh = false): string {
    if (!forceRefresh && this.cachedBinaryPath && fs.existsSync(this.cachedBinaryPath)) {
      return this.cachedBinaryPath;
    }

    const candidates: string[] = [];
    if (process.env.ANTIGRAVITY_CLI_PATH) {
      candidates.push(process.env.ANTIGRAVITY_CLI_PATH.trim());
    }
    const home = os.homedir();
    candidates.push(
      path.join(home, '.local', 'bin', 'agy'),
      '/opt/homebrew/bin/agy',
      '/usr/local/bin/agy',
    );

    const envPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const dir of envPath) {
      if (dir.includes(`${path.sep}.gemini${path.sep}antigravity${path.sep}bin`)) continue;
      candidates.push(path.join(dir, 'agy'));
    }

    const seen = new Set<string>();
    for (const candidate of candidates) {
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      if (candidate.includes(`${path.sep}.gemini${path.sep}antigravity${path.sep}bin`)) continue;
      try {
        if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) continue;
        const versionOut = execFileSync(candidate, ['--version'], {
          encoding: 'utf-8',
          timeout: 5000,
          stdio: ['ignore', 'pipe', 'pipe'],
        }).trim();
        if (/^\d+\.\d+\.\d+/.test(versionOut)) {
          this.cachedBinaryPath = candidate;
          return candidate;
        }
      } catch {
        // Not the Antigravity CLI binary; keep scanning
      }
    }

    throw new Error(
      'Google Antigravity CLI (`agy`) was not found. Install it at ~/.local/bin/agy or set ANTIGRAVITY_CLI_PATH.',
    );
  }

  async getVersion(): Promise<{ available: boolean; path: string; version: string; error?: string }> {
    try {
      const bin = this.resolveBinaryPath();
      const { stdout } = await execFileAsync(bin, ['--version'], {
        cwd: this.getRuntimeDir(),
        timeout: 6000,
      });
      return {
        available: true,
        path: bin,
        version: stripAnsiAndSpinners(stdout).trim(),
      };
    } catch (err: any) {
      return {
        available: false,
        path: '',
        version: '',
        error: err?.message || 'Antigravity CLI unavailable.',
      };
    }
  }

  private async execUtility(args: string[], timeoutMs = 20000): Promise<string> {
    const bin = this.resolveBinaryPath();
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd: this.getRuntimeDir(),
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });
    return `${stdout || ''}\n${stderr || ''}`.trim();
  }

  async listModels(): Promise<{ families: AntigravityModelFamily[]; models: AntigravityFlatModel[] }> {
    const out = await this.execUtility(['models'], 20000);
    return parseAgyModelsOutput(out);
  }

  async getUsage(): Promise<AntigravityQuotaItem[]> {
    const out = await this.execUtility(['usage'], 20000);
    return parseAgyUsageOutput(out);
  }

  async listAgents(): Promise<AntigravityAgentInfo[]> {
    const out = await this.execUtility(['agents'], 15000);
    return parseAgyAgentsOutput(out);
  }

  async listMcpServers(): Promise<AntigravityMcpServer[]> {
    const out = await this.execUtility(['mcp', 'list'], 15000);
    return parseAgyMcpListOutput(out);
  }

  async toggleMcpServer(name: string, enabled: boolean): Promise<string> {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('MCP server name is required.');
    return this.execUtility(['mcp', enabled ? 'enable' : 'disable', cleanName], 15000);
  }

  async listPlugins(): Promise<AntigravityPluginInfo[]> {
    const out = await this.execUtility(['plugin', 'list'], 15000);
    return parseAgyPluginsOutput(out);
  }

  async togglePlugin(name: string, enabled: boolean): Promise<string> {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Plugin name is required.');
    return this.execUtility(['plugin', enabled ? 'enable' : 'disable', cleanName], 15000);
  }

  async getChangelog(): Promise<string> {
    const out = await this.execUtility(['changelog'], 15000);
    return stripAnsiAndSpinners(out).split('\n').slice(0, 90).join('\n').trim();
  }

  async runUpdate(): Promise<string> {
    const out = await this.execUtility(['update'], 120000);
    this.cachedBinaryPath = null;
    return stripAnsiAndSpinners(out).trim();
  }

  async executePrompt(
    config: AntigravityConfig,
    req: AntigravityChatRequest,
  ): Promise<AntigravityChatResponse> {
    if (req.signal?.aborted) {
      const err = new Error('Request cancelled.');
      err.name = 'AbortError';
      throw err;
    }

    const bin = this.resolveBinaryPath();
    const useStream = typeof req.onDelta === 'function';
    const timeoutSec = Math.max(
      15,
      Math.min(600, Math.round((req.timeoutMs || config.printTimeoutSec * 1000 || 120000) / 1000)),
    );

    let tempImageDir: string | null = null;
    const imageFiles: string[] = [];
    const allImages: AntigravityImageAttachment[] = [
      ...(Array.isArray(req.images) ? req.images : []),
      ...(Array.isArray(req.messages)
        ? req.messages.flatMap((m) => (Array.isArray(m.images) ? m.images : []))
        : []),
    ];

    try {
      if (allImages.length > 0) {
        tempImageDir = path.join(this.getRuntimeDir(), 'tmp', uuidv4());
        fs.mkdirSync(tempImageDir, { recursive: true });
        allImages.forEach((img, index) => {
          const ext = extFromMime(img.mimeType);
          const filePath = path.join(tempImageDir!, `attachment-${index + 1}.${ext}`);
          fs.writeFileSync(filePath, Buffer.from(img.base64, 'base64'));
          imageFiles.push(filePath);
        });
      }

      const composedPrompt = this.composePrompt(config, req, imageFiles);
      const args: string[] = [
        '-p',
        composedPrompt,
        '--output-format',
        useStream ? 'stream-json' : 'json',
        '--print-timeout',
        `${timeoutSec}s`,
      ];

      const effective = resolveEffectiveModelAndEffort(config.model, config.effort);
      if (effective.model) {
        args.push('--model', effective.model);
      }
      if (effective.effort) {
        args.push('--effort', effective.effort);
      }
      if (config.agent) {
        args.push('--agent', config.agent);
      }
      if (config.mode) {
        args.push('--mode', config.mode);
      }
      if (config.sandbox) {
        args.push('--sandbox');
      }
      if (config.disableSlashCommands) {
        args.push('--disable-slash-commands');
      }
      if (req.jsonSchema) {
        args.push('--json-schema', JSON.stringify(req.jsonSchema));
      }
      if (tempImageDir) {
        args.push('--add-dir', tempImageDir);
      }

      const sessionSettings = this.buildSessionSettings(config, tempImageDir, Boolean(req.textOnly));
      args.push('--settings', JSON.stringify(sessionSettings));

      return await this.spawnAgy(bin, args, {
        useStream,
        timeoutMs: timeoutSec * 1000 + 10000,
        signal: req.signal,
        onDelta: req.onDelta,
        fallbackModel: effective.model || config.model || 'antigravity-default',
        fallbackEffort: effective.effort || config.effort || '',
      });
    } finally {
      if (tempImageDir) {
        try {
          fs.rmSync(tempImageDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup
        }
      }
    }
  }

  private buildSessionSettings(
    config: AntigravityConfig,
    tempImageDir: string | null,
    textOnly: boolean,
  ): Record<string, unknown> {
    const extra = config.extraSettings && typeof config.extraSettings === 'object' ? config.extraSettings : {};
    const allowRules: string[] = [];
    const denyRules: string[] = ['write_file(*)', 'run_command(*)'];
    if (tempImageDir) {
      allowRules.push(`read_file(${tempImageDir}/**)`);
    }
    return {
      ...extra,
      toolPermission: textOnly ? 'strict' : tempImageDir ? 'always-proceed' : config.toolPermission || 'strict',
      disableSlashCommands: textOnly || Boolean(config.disableSlashCommands),
      useG1Credits: Boolean(config.useG1Credits),
      verbosity: config.verbosity || 'low',
      showTips: false,
      showFeedbackSurvey: false,
      notifications: false,
      ...(tempImageDir
        ? {
            permissions: {
              allow: allowRules,
              deny: denyRules,
            },
          }
        : {}),
      ...(textOnly
        ? { permissions: { allow: [], deny: ['read_file(*)', 'write_file(*)', 'run_command(*)', 'mcp(*)'] } }
        : {}),
    };
  }

  private composePrompt(
    config: AntigravityConfig,
    req: AntigravityChatRequest,
    imageFiles: string[],
  ): string {
    const parts: string[] = [];

    parts.push(
      'EXECUTION CONTEXT: You are executing an application request inside Flaptap. ' +
        'Follow ONLY the System Instructions and User Request below. ' +
        'Do NOT inspect workspace files, do NOT run shell commands, and do NOT append coding-agent status tables or Brief cards.',
    );

    if (config.systemInstructions.trim()) {
      parts.push(`GLOBAL USER PREFERENCES:\n${config.systemInstructions.trim()}`);
    }

    if (req.systemPrompt?.trim()) {
      parts.push(`SYSTEM INSTRUCTIONS:\n${req.systemPrompt.trim()}`);
    }

    if (req.youtubeUrl?.trim()) {
      parts.push(`SOURCE VIDEO URL:\n${req.youtubeUrl.trim()}`);
    }

    if (imageFiles.length > 0) {
      parts.push(
        `ATTACHED IMAGES (inspect these files directly with view_file before answering):\n${imageFiles
          .map((f, i) => `- Image ${i + 1}: ${f}`)
          .join('\n')}`,
      );
    }

    if (Array.isArray(req.messages) && req.messages.length > 0) {
      const transcript = req.messages
        .map((m) => `${m.role === 'assistant' ? 'ASSISTANT' : 'USER'}:\n${String(m.content || '').trim()}`)
        .join('\n\n');
      parts.push(`CONVERSATION HISTORY & LATEST MESSAGE:\n${transcript}`);
    } else if (req.userPrompt?.trim()) {
      parts.push(`USER REQUEST:\n${req.userPrompt.trim()}`);
    }

    if (req.json && !req.jsonSchema) {
      parts.push('OUTPUT FORMAT REQUIREMENT: Return ONLY valid JSON with no markdown fences and no extra commentary.');
    }

    return parts.join('\n\n---\n\n');
  }

  private spawnAgy(
    bin: string,
    args: string[],
    opts: {
      useStream: boolean;
      timeoutMs: number;
      signal?: AbortSignal;
      onDelta?: (chunk: string) => void;
      fallbackModel: string;
      fallbackEffort: string;
    },
  ): Promise<AntigravityChatResponse> {
    const startedAt = Date.now();
    return new Promise((resolve, reject) => {
      const child = spawn(bin, args, {
        cwd: this.getRuntimeDir(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdoutBuffer = '';
      let fullStdout = '';
      let stderrText = '';
      let streamedText = '';
      let resultEnvelope: any = null;
      let settled = false;

      const cleanup = () => {
        clearTimeout(timer);
        if (opts.signal && onAbort) {
          opts.signal.removeEventListener('abort', onAbort);
        }
      };

      const finishError = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onAbort = () => {
        try {
          child.kill('SIGTERM');
          setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {}
          }, 1500);
        } catch {}
        const abortErr = new Error('Request cancelled.');
        abortErr.name = 'AbortError';
        finishError(abortErr);
      };

      if (opts.signal) {
        if (opts.signal.aborted) {
          onAbort();
          return;
        }
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }

      const timer = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {}
        finishError(new Error(`Google Antigravity timed out after ${Math.round(opts.timeoutMs / 1000)}s.`));
      }, opts.timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf-8');
        fullStdout += text;
        if (!opts.useStream) return;

        stdoutBuffer += text;
        const lines = stdoutBuffer.split('\n');
        stdoutBuffer = lines.pop() || '';
        for (const line of lines) {
          const parsed = parseNdjsonStreamLine(line);
          if (!parsed) continue;
          if (parsed.type === 'delta' && parsed.textDelta) {
            streamedText += parsed.textDelta;
            opts.onDelta?.(parsed.textDelta);
          } else if (parsed.type === 'result') {
            resultEnvelope = parsed.result;
          }
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrText += chunk.toString('utf-8');
      });

      child.on('error', (err) => {
        finishError(new Error(`Failed to start Google Antigravity CLI: ${err.message}`));
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        cleanup();

        if (opts.useStream && stdoutBuffer.trim()) {
          const parsed = parseNdjsonStreamLine(stdoutBuffer);
          if (parsed?.type === 'delta' && parsed.textDelta) {
            streamedText += parsed.textDelta;
            opts.onDelta?.(parsed.textDelta);
          } else if (parsed?.type === 'result') {
            resultEnvelope = parsed.result;
          }
        }

        if (!opts.useStream) {
          try {
            const lines = fullStdout
              .split('\n')
              .map((l) => l.trim())
              .filter((l) => l.startsWith('{'));
            const candidate = lines[lines.length - 1] || fullStdout.trim();
            resultEnvelope = JSON.parse(candidate);
          } catch {
            resultEnvelope = null;
          }
        }

        const status = String(resultEnvelope?.status || '').toUpperCase();
        if (status && status !== 'SUCCESS') {
          const msg = resultEnvelope?.error || stderrText.trim() || `Antigravity exited with status ${status}`;
          reject(new Error(stripAnsiAndSpinners(msg)));
          return;
        }

        if (!resultEnvelope && code !== 0) {
          const msg = stripAnsiAndSpinners(stderrText || fullStdout).trim() || `Antigravity exited with code ${code}`;
          reject(new Error(msg));
          return;
        }

        const rawContent = String(
          resultEnvelope?.response ?? (streamedText || fullStdout),
        ).trim();
        const content = stripAgentBriefFooter(rawContent);

        const rawUsage = resultEnvelope?.usage || {};
        const usage = {
          inputTokens: Number(rawUsage.input_tokens || 0),
          outputTokens: Number(rawUsage.output_tokens || 0),
          thinkingTokens: Number(rawUsage.thinking_tokens || 0),
          cacheReadTokens: Number(rawUsage.cache_read_tokens || 0),
          totalTokens: Number(rawUsage.total_tokens || 0),
        };

        const durationMs = resultEnvelope?.duration_seconds
          ? Math.round(Number(resultEnvelope.duration_seconds) * 1000)
          : Date.now() - startedAt;

        resolve({
          content,
          structuredOutput: resultEnvelope?.structured_output,
          modelUsed: opts.fallbackModel,
          providerName: 'Google Antigravity',
          effortUsed: opts.fallbackEffort,
          conversationId: resultEnvelope?.conversation_id || undefined,
          durationMs,
          usage,
        });
      });
    });
  }
}

function extFromMime(mimeType: string): string {
  const clean = String(mimeType || '').toLowerCase();
  if (clean.includes('png')) return 'png';
  if (clean.includes('webp')) return 'webp';
  if (clean.includes('gif')) return 'gif';
  return 'jpg';
}
