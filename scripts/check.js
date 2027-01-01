/**
 * One command that runs what a change needs, side by side, and nothing else.
 *
 *   npm run check             finishing a task: unit suites, plus the journeys and screens the changed files touch
 *   npm run check -- --list   only say what would run
 *   npm run check:push        before a push (the git hook runs it): build, every unit suite, every journey
 *   npm run check:release     before a deploy: the push checks, then every page on all 27 screens
 */
const { execFileSync, spawn } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const mode = ['push', 'release'].find((m) => process.argv.includes(`--${m}`)) || 'change';
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);

/** Phone, tablet and laptop: most layout defects show on one of them. The full matrix belongs to a release. */
const SMOKE_SCREENS = 'iphone-393,ipad-820,laptop-1280';
/** Every layout. The studio's menus and dialogs are opened by the release run. */
const STUDIO = 'studio-immerse,studio-watch,studio-echo,studio-study,studio-read,studio-test,studio-phrase,studio-course';

/** The first rule that matches a file decides. Names are filters of run_tests.js and audit_screens.js. */
const AREAS = [
  { files: /^frontend\/(studio|lenses|player|immerse)/, journeys: 'playroom', screens: STUDIO },
  { files: /^frontend\/playroom/, journeys: 'playroom', screens: 'playroom' },
  { files: /^frontend\/content-max/, journeys: 'journeys', screens: 'max,studio-course' },
  { files: /^frontend\/ai-chat/, journeys: 'ai_chat', screens: 'ai-chat' },
  { files: /^frontend\/(ai-engines|antigravity)/, journeys: 'journeys', screens: 'ai-engines' },
  { files: /^frontend\/(generate-phrases|learning-library)/, journeys: 'phrases', screens: 'phrase-builder' },
  { files: /^frontend\/(anything-to-phrases|american-extractor)/, journeys: 'phrases', screens: 'phrase-miner' },
  { files: /^frontend\/phrase-library/, journeys: 'phrases', screens: 'phrase-library' },
  { files: /^frontend\/speaking/, journeys: 'journeys', screens: 'dialogues,phonetics' },
  { files: /^frontend\/(home|vocabulary|progress|settings|think-aloud|install)/, journeys: 'journeys', screens: ([, name]) => name },
  { files: /^frontend\/.*\.(js|css|html|svg)$/, journeys: 'journeys', screens: 'home,playroom,studio-watch,vocabulary,settings' },
  { files: /^backend\/src\/modules\/(playroom|tracks)/, journeys: 'playroom' },
  { files: /^backend\/src\/modules\/(phrases|american-extractor|learning-library)/, journeys: 'phrases' },
  { files: /^backend\/src\/modules\/ai-chat/, journeys: 'ai_chat' },
  { files: /^backend\/src\/modules/, journeys: 'journeys' },
  { files: /^(backend\/|scripts\/(lib|fixtures|run_tests)|skills\/|package\.json)/, journeys: 'playroom,journeys,phrases,ai_chat' },
  { files: /^scripts\/test_(\w+)_e2e\.js$/, journeys: ([, name]) => name },
  { files: /^scripts\/audit_screens\.js$/, screens: 'home,playroom,studio-watch,vocabulary,settings' },
];

function planFor(files) {
  const journeys = new Set();
  const screens = new Set();
  for (const file of files) {
    const area = AREAS.find((a) => a.files.test(file));
    const pick = (value) => (typeof value === 'function' ? value(area.files.exec(file)) : value || '').split(',').filter(Boolean);
    if (!area) continue;
    pick(area.journeys).forEach((name) => journeys.add(name));
    pick(area.screens).forEach((name) => screens.add(name));
  }
  return { journeys: [...journeys], screens: [...screens] };
}

function run(label, command, args) {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(command, args, { cwd: ROOT, env: process.env });
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => {
      console.log(`${code ? 'FAIL' : 'pass'}  ${label}  ${((Date.now() - started) / 1000).toFixed(0)}s`);
      if (code) console.log(output.split('\n').slice(-40).join('\n'));
      resolve(code === 0);
    });
  });
}

const node = (label, script, ...args) => () => run(label, process.execPath, [path.join(__dirname, script), ...args]);

(async () => {
  const changed = [...new Set([...git('diff', '--name-only', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')])];
  const code = changed.filter((file) => !/\.(md|txt)$/.test(file));
  if (mode === 'change' && !code.length) return console.log('No code changed, nothing to check.');

  // Steps of one stage run together. A stage never uses more than 8 workers.
  const build = () => run('build', 'npm', ['run', 'build']);
  const stages = [];
  if (mode === 'change') {
    const { journeys, screens } = planFor(code);
    if (code.some((file) => file.startsWith('backend/'))) stages.push([build]);
    stages.push([
      node('unit suites', 'run_tests.js', '--workers=2'),
      ...(journeys.length ? [node(`journeys: ${journeys.join(', ')}`, 'run_tests.js', '--e2e', '--workers=2', journeys.join(','))] : []),
      ...(screens.length ? [node(`phone, tablet and laptop: ${screens.join(', ')}`, 'audit_screens.js', `--page=${screens.join(',')}`, `--screen=${SMOKE_SCREENS}`, '--jobs=4')] : []),
    ]);
    console.log(`${code.length} changed files · journeys: ${journeys.join(', ') || 'none'} · screens: ${screens.join(', ') || 'none'}`);
  } else {
    stages.push([build], [node('unit suites', 'run_tests.js', '--workers=4'), node('all journeys', 'run_tests.js', '--e2e', '--workers=4')]);
    if (mode === 'release') {
      stages.push([node('all screens, English, light', 'audit_screens.js', '--jobs=6')]);
      stages.push([node('all screens, Arabic, dark', 'audit_screens.js', '--lang=ar', '--theme=dark', '--jobs=6')]);
    }
  }
  if (process.argv.includes('--list')) return undefined;
  for (const stage of stages) {
    if ((await Promise.all(stage.map((step) => step()))).includes(false)) process.exit(1);
  }
  console.log('All checks passed.');
  return undefined;
})();
