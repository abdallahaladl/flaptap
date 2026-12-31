/**
 * A learner's browser for the end-to-end suites: one tab on an isolated server, nothing from
 * outside, every page error collected, and a stand-in AI provider one call away.
 */
const path = require('path');
const puppeteer = require('puppeteer');
const { createMockProvider, KEY } = require('../fixtures/mock_ai_provider');
const { ROOT, startTestServer } = require('./test_server');

/**
 * Runs `steps` with a tab and its helpers. A failure leaves a picture of the page in data/audit_screenshots/.
 * @param {string} name                       used for the picture
 * @param {(request, url) => boolean} answer  answers a request itself when it returns true
 */
async function withBrowser(name, steps, answer = () => false) {
  const { server: mock } = createMockProvider();
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const server = await startTestServer();
  const { base } = server;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  const problems = [];
  page.setDefaultTimeout(8000);
  await page.setViewport({ width: 1360, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url();
    if (answer(request, url)) return;
    if (url.startsWith(base) || /^(data|blob):/.test(url)) request.continue();
    else request.abort();
  });
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    // Suites ask for 401 and 503 on purpose, and outside requests are cut off above.
    if (message.type() === 'error' && !/status of (401|503)|ERR_FAILED/.test(message.text())) problems.push(message.text());
  });

  const until = (check, ...args) => page.waitForFunction(check, { polling: 100 }, ...args);
  const tab = {
    ...server,
    page,
    problems,
    until,
    go: (address) => page.goto(base + address, { waitUntil: 'networkidle2' }),
    press: (selector) => page.waitForSelector(selector, { visible: true }).then((el) => el.click()),
    /** Waits until a visible element shows these words. */
    shows: (selector, words) => until((s, w) => [...document.querySelectorAll(s)].some((el) => el.checkVisibility() && el.innerText.includes(w)), selector, words),
    api: (address, options = {}) =>
      page.evaluate(async (a, o) => (await fetch(a, { ...o, headers: { 'Content-Type': 'application/json' } })).json(), address, options),
    async fill(selector, value) {
      await page.waitForSelector(selector, { visible: true });
      await page.$eval(selector, (el) => (el.value = ''));
      await page.type(selector, value);
    },
    /** Joins through the form that is open on the page. */
    async join({ name: learner, email, password }) {
      await tab.press('[data-auth-tab="register"]');
      await tab.fill('#reg-name', learner);
      await tab.fill('#reg-email', email);
      await tab.fill('#reg-password', password);
      await tab.press('#register-form button[type="submit"]');
    },
    async useStandInAi() {
      const result = await tab.api('/api/ai-engines/connections', {
        method: 'POST',
        body: JSON.stringify({ label: 'Stand-in', baseUrl: `http://127.0.0.1:${mock.address().port}/ok/v1`, apiKey: KEY, format: 'openai-chat', model: 'mock-large', activate: true }),
      });
      if (result.statusCode) throw new Error(result.message);
    },
  };
  try {
    await steps(tab);
    if (problems.length) throw new Error(`The console shows errors:\n${problems.join('\n')}`);
  } catch (error) {
    console.error('Failed at', page.url(), problems);
    await page.screenshot({ path: path.join(ROOT, 'data', 'audit_screenshots', `failure-${name}.png`) }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
    mock.close();
    server.stop();
  }
}

/** Runs a suite as a program: one line per step, exit code 1 on the first failure. */
function runSuite(title, main) {
  main((text) => console.log(`  ✓ ${text}`)).then(
    () => console.log(`\n${title}: all checks passed.`),
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}

module.exports = { ROOT, runSuite, withBrowser };
