/** Sign-in, sessions and page safety, checked on a real server with a temporary database. */
const assert = require('assert');
const { DatabaseSync } = require('node:sqlite');
const { registerAccount, startTestServer } = require('./lib/test_server');

(async () => {
  const server = await startTestServer();
  const { base } = server;
  const post = (path, body, headers = {}) =>
    fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try {
    const learner = await registerAccount(base);

    // Registering over an existing address never touches that account, even one without a password.
    const db = new DatabaseSync(server.dbPath);
    db.prepare("UPDATE users SET password_hash = '' WHERE id = ?").run(learner.user.id);
    const takeover = await post('/api/auth/register', { ...learner.account, password: 'Another-password-1' });
    assert(takeover.status >= 400 && takeover.status < 500, `takeover answered ${takeover.status}`);
    assert.strictEqual(db.prepare('SELECT password_hash AS p FROM users WHERE id = ?').get(learner.user.id).p, '');
    db.close();

    // Guessing a password is stopped, and the answer says how long to wait.
    const victim = await registerAccount(base);
    let refused;
    for (let i = 0; i < 9; i++) refused = await post('/api/auth/login', { email: victim.account.email, password: `wrong-${i}` });
    assert.strictEqual(refused.status, 429);
    assert(Number(refused.headers.get('retry-after')) > 0);
    assert.strictEqual((await refused.json()).code, 'too_many_attempts');

    // The session cookie cannot be read by scripts and works without any stored token.
    const other = await registerAccount(base);
    const login = await post('/api/auth/login', { email: other.account.email, password: other.account.password });
    const setCookie = login.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const cookie = setCookie.split(';')[0];
    assert.strictEqual((await (await fetch(`${base}/api/auth/me`, { headers: { cookie } })).json()).authenticated, true);

    // A page from another site cannot change anything with that cookie, nor read an answer.
    const time = { listening: 5 };
    const foreign = await post('/api/practice/time', time, { cookie, origin: 'https://evil.test' });
    assert.strictEqual(foreign.status, 403);
    assert.strictEqual(foreign.headers.get('access-control-allow-origin'), null);
    assert.strictEqual((await post('/api/practice/time', time, { cookie, origin: base })).ok, true);
    assert.strictEqual((await post('/api/practice/time', time)).status, 401);

    // Only the page's own inline scripts carry the one-time key, and it changes every time.
    const page = await fetch(`${base}/vocabulary`);
    const nonce = /'nonce-([^']+)'/.exec(page.headers.get('content-security-policy'))[1];
    const policy = page.headers.get('content-security-policy');
    assert(policy.includes("connect-src 'self' https://www.youtube.com;"), 'the player reads video titles from YouTube');
    const html = await page.text();
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)];
    assert(inline.length > 0 && inline.every(([, attrs]) => attrs.includes(`nonce="${nonce}"`)), 'an inline script has no key');
    const again = (await fetch(`${base}/vocabulary`)).headers.get('content-security-policy');
    assert(!again.includes(nonce));

    // Old addresses forward, and the public health answer says nothing about the computer.
    const old = await fetch(`${base}/history?track=media_hub`, { redirect: 'manual' });
    assert.deepStrictEqual([old.status, old.headers.get('location')], [302, '/progress?track=media_hub']);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.deepStrictEqual(Object.keys(health).sort(), ['status', 'timestamp', 'uptime_seconds']);
    const full = await (await fetch(`${base}/api/health`, { headers: { cookie } })).json();
    assert(full.checks && !JSON.stringify(full).includes('sqlite'));
    console.log('Security: all checks passed.');
  } finally {
    server.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
