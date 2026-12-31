#!/usr/bin/env node
/**
 * Comprehensive Unit & Integration Test Suite for Google Antigravity Engine.
 * Exercises binary resolution, CLI output parsers, schema introspection,
 * NDJSON streaming, SQLite config persistence, and centralized service enforcement.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const distRoot = path.resolve(__dirname, '../backend/dist');

const { SqliteService } = require(path.join(distRoot, 'core/database/sqlite.service.js'));
const {
  AntigravityCliRunner,
  parseAgyModelsOutput,
  parseAgyUsageOutput,
  parseAgyMcpListOutput,
  parseAgyPluginsOutput,
  parseAgyAgentsOutput,
  parseNdjsonStreamLine,
  resolveEffectiveModelAndEffort,
  stripAgentBriefFooter,
  isOrchestratorModelSlug,
} = require(path.join(distRoot, 'modules/antigravity/antigravity-cli.runner.js'));
const {
  AntigravitySyncService,
  extractDynamicSchemaFields,
} = require(path.join(distRoot, 'modules/antigravity/antigravity-sync.service.js'));
const { AntigravityRepository } = require(
  path.join(distRoot, 'modules/antigravity/antigravity.repository.js'),
);
const { AntigravityService } = require(
  path.join(distRoot, 'modules/antigravity/antigravity.service.js'),
);

let passed = 0;
function check(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log(`  ✓ ${msg}`);
}

async function run() {
  console.log('\n=== Antigravity Unit Test Suite ===');

  // 1. Model output parsing (reasoning families + orchestrators)
  const sampleModels = `
\x1b[2K⠋ Fetching available models...
gemini-4-neon-high             Gemini 4 Neon (High)
gemini-4-neon-xhigh            Gemini 4 Neon (XHigh)
gemini-4-neon-medium           Gemini 4 Neon (Medium)
gemini-4-neon-low              Gemini 4 Neon (Low)
gemini-pro-orchestrator-neon   Orchestrator (Neon)
gemini-pro-orchestrator        Orchestrator (Carbon)
gemini-pro-orchestrator-argon  Orchestrator (Argon)
claude-sonnet-5-5-high         Claude Sonnet 5.5 (High)
`;
  const parsedModels = parseAgyModelsOutput(sampleModels);
  check(parsedModels.models.length === 8, 'Parsed all 8 models from noisy ANSI spinner output');
  const neon = parsedModels.families.find((f) => f.id === 'gemini-4-neon');
  check(
    Boolean(neon) && neon.supportsEffort && neon.efforts.join(',') === 'low,medium,high,xhigh',
    'Grouped Gemini 4 Neon family with sorted efforts [low,medium,high,xhigh]',
  );
  const orch = parsedModels.families.find((f) => f.id === 'orchestrator');
  check(
    Boolean(orch) && orch.category === 'orchestrator' && !orch.supportsEffort && orch.variants.length === 3,
    'Grouped Orchestrator variants cleanly without adjustable effort',
  );

  // 2. Effective --model + --effort resolution (no CLI conflict)
  check(
    isOrchestratorModelSlug('gemini-pro-orchestrator-neon'),
    'Detected Orchestrator slug accurately',
  );
  const eff1 = resolveEffectiveModelAndEffort('gemini-4-neon-high', 'xhigh');
  check(
    eff1.model === 'gemini-4-neon-xhigh' && !eff1.effort,
    'Resolved conflicting slug suffix + requested effort into unified slug gemini-4-neon-xhigh',
  );
  const eff2 = resolveEffectiveModelAndEffort('gemini-pro-orchestrator-neon', 'high');
  check(
    eff2.model === 'gemini-pro-orchestrator-neon' && !eff2.effort,
    'Omitted --effort flag for fixed-budget Orchestrator model',
  );
  const eff3 = resolveEffectiveModelAndEffort('gemini-4-hydrogen', 'low');
  check(
    eff3.model === 'gemini-4-hydrogen' && eff3.effort === 'low',
    'Preserved base model + --effort when no suffix present',
  );

  // 3. Usage, MCP, Plugins, Agents & Brief Footer sanitization
  const sampleUsage = `
Quota:
Gemini Models          Weekly Limit Remaining     44%       2026-12-09 16:13 EET
Gemini Models          Five Hour Limit Remaining  48%       2026-12-04 18:43 EET
Claude and GPT models  Weekly Limit Remaining     0%        2026-12-10 16:57 EET
Claude and GPT models  Five Hour Limit Remaining  disabled
`;
  const quota = parseAgyUsageOutput(sampleUsage);
  check(quota.length === 4, 'Parsed 4 quota rows from agy usage output');
  check(quota[0].remainingPercent === 44 && !quota[0].disabled, 'Parsed active percentage quota');
  check(quota[3].disabled === true && quota[3].remainingPercent === null, 'Parsed disabled quota bucket');

  const mcpList = parseAgyMcpListOutput(
    'NAME      TYPE   STATUS   COMMAND/URL\nlinkedin  stdio  enabled  /usr/local/bin/node mcp\n',
  );
  check(mcpList.length === 1 && mcpList[0].name === 'linkedin' && mcpList[0].enabled, 'Parsed MCP server list');

  check(parseAgyPluginsOutput('No plugins installed.\n').length === 0, 'Handled empty plugin list');
  const agents = parseAgyAgentsOutput('code-reviewer  user  Reviews diffs carefully\n');
  check(agents.length === 1 && agents[0].name === 'code-reviewer', 'Parsed custom agents');

  const cleaned = stripAgentBriefFooter('Hello learner!\n\n---\n### ⚡ Executive Brief & Action Status\n- Status: ok');
  check(cleaned === 'Hello learner!', 'Stripped agent brief footer cleanly from response text');

  // 4. Dynamic Schema extraction
  const schemaFields = extractDynamicSchemaFields({
    properties: {
      colorScheme: { type: 'string', enum: ['dark', 'light'] },
      allowNonWorkspaceAccess: { type: 'boolean', default: false, description: 'Read outside workspace' },
      historySize: { type: 'integer', minimum: -1, default: 2000, description: 'History cap' },
      futureSettingFlag: { type: 'boolean', default: true, description: 'Brand new CLI feature' },
    },
  });
  check(
    !schemaFields.some((f) => f.key === 'colorScheme') &&
      schemaFields.some((f) => f.key === 'futureSettingFlag'),
    'Dynamic schema extractor excludes TUI-only keys and surfaces new Antigravity settings automatically',
  );

  // 5. NDJSON stream parser
  const deltaEvt = parseNdjsonStreamLine(
    '{"event":"step_update","step_update":{"step_type":"agent_response","text_delta":"Hi "}}',
  );
  const resultEvt = parseNdjsonStreamLine(
    '{"event":"result","result":{"status":"SUCCESS","response":"Hi there","usage":{"total_tokens":42}}}',
  );
  check(deltaEvt?.type === 'delta' && deltaEvt.textDelta === 'Hi ', 'Parsed stream-json text_delta');
  check(resultEvt?.type === 'result' && resultEvt.result.usage.total_tokens === 42, 'Parsed stream-json result');

  // 6. Binary resolution check (never picks ~/.gemini/antigravity/bin/agy wrapper)
  // A stand-in program, so the result never depends on what this computer has installed or how busy it is.
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-agy-'));
  const wrapperDir = path.join(binDir, '.gemini', 'antigravity', 'bin');
  fs.mkdirSync(wrapperDir, { recursive: true });
  for (const dir of [binDir, wrapperDir]) fs.writeFileSync(path.join(dir, 'agy'), '#!/bin/sh\necho 1.5.24\n', { mode: 0o755 });
  process.env.ANTIGRAVITY_CLI_PATH = path.join(binDir, 'agy');
  const runner = new AntigravityCliRunner();
  const resolvedPath = runner.resolveBinaryPath(true);
  check(resolvedPath === path.join(binDir, 'agy'), 'The configured program is used first');
  check(
    resolvedPath && !resolvedPath.includes(`${path.sep}.gemini${path.sep}antigravity${path.sep}bin`),
    `Resolved real Antigravity CLI binary (${resolvedPath})`,
  );

  // 7. SQLite Config persistence, per-user isolation, run logs & centralized enforcement
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-ag-unit-'));
  process.env.FLAPTAP_SQLITE_PATH = path.join(tmpDir, 'test.sqlite');
  const sqlite = new SqliteService();

  const repo = new AntigravityRepository(sqlite);
  const sync = new AntigravitySyncService(runner);
  let capturedConfig = null;
  const mockRunner = {
    resolveBinaryPath: () => resolvedPath,
    getVersion: async () => ({ available: true, path: resolvedPath, version: '1.5.24' }),
    executePrompt: async (cfg, req) => {
      capturedConfig = cfg;
      if (req.onDelta) req.onDelta('Streamed ');
      return {
        content: '{"ok":true}',
        modelUsed: cfg.model,
        providerName: 'Google Antigravity',
        effortUsed: cfg.effort,
        durationMs: 120,
        usage: { inputTokens: 10, outputTokens: 5, thinkingTokens: 2, cacheReadTokens: 0, totalTokens: 15 },
      };
    },
  };
  const service = new AntigravityService(mockRunner, repo, sync);

  // Disable CLI file mirroring in unit test
  const saved = service.updateConfig('user_a', {
    model: 'gemini-4-carbon-high',
    effort: 'high',
    mode: 'auto',
    toolPermission: 'strict',
    syncCliSettings: false,
    systemInstructions: 'Keep answers crisp.',
  });
  check(saved.model === 'gemini-4-carbon-high' && saved.mode === 'auto', 'Persisted user_a Antigravity config');

  const execRes = await service.executeChat('user_a', {
    systemPrompt: 'Test system',
    userPrompt: 'Test prompt',
    feature: 'unit-test',
  });
  check(
    capturedConfig.model === 'gemini-4-carbon-high' &&
      capturedConfig.systemInstructions === 'Keep answers crisp.' &&
      execRes.providerName === 'Google Antigravity',
    'Centralized executeChat enforced saved /antigravity config',
  );

  const runs = service.listRecentRuns('user_a', 10);
  check(runs.length === 1 && runs[0].feature === 'unit-test' && runs[0].inputTokens === 10, 'Recorded run telemetry log');

  const reset = service.resetConfig('user_a');
  check(reset.model === 'gemini-helium-high', 'Reset Antigravity config to clean defaults');

  const deleted = service.deleteUserData('user_a');
  check(deleted.configsRemoved === 1 && deleted.logsRemoved === 1, 'Cleaned up all user Antigravity data on delete');

  sqlite.onModuleDestroy();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.rmSync(binDir, { recursive: true, force: true });

  console.log(`\n✅ All ${passed} Antigravity unit assertions passed!\n`);
}

run().catch((err) => {
  console.error('❌ Antigravity unit suite failed:', err);
  process.exit(1);
});
