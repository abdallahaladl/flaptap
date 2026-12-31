/**
 * Runs every offline suite, a few at a time, and ends with one count.
 *
 *   npm test                 all unit suites
 *   npm run test:e2e         all browser suites, on isolated servers
 *   npm test -- home,plus    only suites whose name contains one of these
 *   --workers=2              how many suites run at once
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const inBrowser = args.includes('--e2e');
const wanted = (args.find((arg) => !arg.startsWith('--')) || '').split(',').filter(Boolean);
const BROWSER_SUITES = ['test_media_hub_e2e.js', 'test_journeys_e2e.js', 'test_phrases_e2e.js', 'test_ai_chat_e2e.js'];
const suites = (inBrowser ? BROWSER_SUITES : fs.readdirSync(__dirname).filter((f) => /^test_.*_unit\.js$/.test(f) || f === 'test_timing_extractor.py'))
  .filter((f) => !wanted.length || wanted.some((w) => f.includes(w)));

/** Every suite has its own temporary database, so they never wait for each other. */
const WORKERS = Number(args.find((arg) => arg.startsWith('--workers='))?.split('=')[1]) || (inBrowser ? 4 : 6);
const failed = [];

function runSuite(file) {
  const started = Date.now();
  return new Promise((resolve) => {
    execFile(
      file.endsWith('.py') ? 'python3' : process.execPath,
      [path.join(__dirname, file)],
      { env: { ...process.env, NODE_ENV: 'test', FLAPTAP_LIVE_TRANSCRIPTS: 'off' }, timeout: 120000, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) failed.push({ file, output: `${stdout}${stderr}` });
        console.log(`${error ? 'FAIL' : 'pass'}  ${file}  ${((Date.now() - started) / 1000).toFixed(1)}s`);
        resolve();
      },
    );
  });
}

async function worker(queue) {
  for (let file = queue.shift(); file; file = queue.shift()) await runSuite(file);
}

(async () => {
  const queue = [...suites];
  await Promise.all(Array.from({ length: WORKERS }, () => worker(queue)));
  for (const { file, output } of failed) console.log(`\n--- ${file}\n${output.split('\n').slice(-25).join('\n')}`);
  console.log(`\n${suites.length - failed.length} of ${suites.length} suites passed.`);
  process.exit(failed.length || !suites.length ? 1 : 0);
})();
