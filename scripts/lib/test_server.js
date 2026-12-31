/**
 * The one server every browser and API suite runs against: this checkout's build, on a free
 * port, with a temporary database and no live transcript fetching. The real service and its data
 * are never touched, so a suite can register accounts and delete things freely.
 */
const { DatabaseSync } = require('node:sqlite');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const LIVE_PORT = '3333';

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/** Suites write accounts and lessons, so the live service is never a valid target. */
function assertNotLive(url) {
  if (new URL(url).port === LIVE_PORT) {
    throw new Error(`Tests never run against the live service (port ${LIVE_PORT}). Unset FLAPTAP_URL to use an isolated server.`);
  }
  return url;
}

async function waitUntilUp(base, server) {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) break;
    try {
      if ((await fetch(`${base}/api/auth/me`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('The test server did not start. Run `npm run build` first.');
}

/**
 * @param {{ copyData?: boolean, env?: Record<string, string>, log?: boolean }} options
 *   copyData starts from a copy of the local database; otherwise the database is empty.
 */
async function startTestServer({ copyData = false, env = {}, log = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-test-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const source = path.join(ROOT, 'data', 'flaptap.sqlite');
  if (copyData && fs.existsSync(source)) {
    const src = new DatabaseSync(source, { readOnly: true });
    src.exec(`VACUUM INTO '${dbPath.replace(/'/g, "''")}'`);
    src.close();
  }
  const port = await freePort();
  const server = spawn(process.execPath, [path.join(ROOT, 'backend', 'dist', 'main.js')], {
    cwd: path.join(ROOT, 'backend'),
    env: {
      ...process.env,
      // An empty home and a bare PATH hide the AI programs signed in on this computer, so a
      // suite can never spend someone's quota. Suites that need answers use the mock provider.
      HOME: dir,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      FLAPTAP_SQLITE_PATH: dbPath,
      FLAPTAP_LIVE_TRANSCRIPTS: 'off',
      FLAPTAP_GUARD_STATE_PATH: path.join(dir, 'guard.json'),
      ...env,
    },
    stdio: log ? 'inherit' : 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  const stop = () => {
    server.kill('SIGTERM');
    fs.rmSync(dir, { recursive: true, force: true });
  };
  try {
    await waitUntilUp(base, server);
  } catch (err) {
    stop();
    throw err;
  }
  return { base, dbPath, dir, stop };
}

async function registerAccount(base, name = 'Test Learner') {
  const stamp = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const account = { email: `t.${stamp}@flaptap.test`, password: `Test-${stamp}`, name };
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Could not register a test account: ${JSON.stringify(body)}`);
  return { ...body, account, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${body.token}` } };
}

/** Runs a suite on FLAPTAP_URL when it is set (never the live service), otherwise on its own server. */
async function withTestServer(run) {
  if (process.env.FLAPTAP_URL) return run(assertNotLive(process.env.FLAPTAP_URL));
  const server = await startTestServer();
  try {
    return await run(server.base);
  } finally {
    server.stop();
  }
}

module.exports = { ROOT, assertNotLive, freePort, registerAccount, startTestServer, withTestServer };
