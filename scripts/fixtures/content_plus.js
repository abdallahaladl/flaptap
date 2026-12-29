/** Shared by the Content Plus suites: the real module on a temp database, with YouTube answered from a table. */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const dist = path.resolve(process.env.FLAPTAP_DIST || path.join(__dirname, '../../backend/dist'));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-content-plus-'));
process.env.NODE_ENV = 'test';
process.env.FLAPTAP_LIVE_TRANSCRIPTS = 'off';
process.env.FLAPTAP_SQLITE_PATH = path.join(tmpDir, 'test.sqlite');
process.env.FLAPTAP_GUARD_STATE_PATH = path.join(tmpDir, 'guard.json');

const load = (file) => require(path.join(dist, file));
const loadPlus = (name) => load(`modules/content-plus/content-plus.${name}.js`);
const { HttpException } = require('../../backend/node_modules/@nestjs/common');
const { NestFactory } = require('../../backend/node_modules/@nestjs/core');

const vid = (n) => `video${String(n).padStart(6, '0')}`;

/* ---------- YouTube answers ---------- */

const row = (n, extra = {}) => ({
  playlistVideoRenderer: {
    videoId: vid(n),
    title: { runs: [{ text: `Lesson ${n}` }] },
    lengthSeconds: '125',
    isPlayable: true,
    ...extra,
  },
});
const more = (token) => ({
  continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } },
});
const firstPage = (rows, { total = rows.length, title = 'English Shadowing' } = {}) => ({
  metadata: { playlistMetadataRenderer: { title } },
  header: {
    playlistHeaderRenderer: {
      ownerText: { runs: [{ text: 'Abdallah', navigationEndpoint: { browseEndpoint: { canonicalBaseUrl: '/@abdallah' } } }] },
      numVideosText: { runs: [{ text: String(total) }, { text: ' videos' }] },
    },
  },
  contents: {
    twoColumnBrowseResultsRenderer: {
      tabs: [
        {
          tabRenderer: {
            content: {
              sectionListRenderer: {
                contents: [
                  { itemSectionRenderer: { contents: [{ playlistVideoListRenderer: { contents: rows } }] } },
                  more('RECOMMENDED_SHELF'),
                ],
              },
            },
          },
        },
      ],
    },
  },
});
const nextPage = (rows) => ({
  onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: rows } }],
});

/** `tabs` maps the last part of a tab's address (`videos`, `streams`, …) to its parameter. */
function channelHtml({ id, handle, title, tabs }) {
  const data = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: Object.entries(tabs).map(([name, params]) => ({
          tabRenderer: {
            endpoint: {
              commandMetadata: { webCommandMetadata: { url: `/${handle}/${name}` } },
              browseEndpoint: { browseId: id, params },
            },
          },
        })),
      },
    },
  };
  return `<html><head><link rel="canonical" href="https://www.youtube.com/channel/${id}">
    <meta property="og:title" content="${title}"><meta property="og:image" content="https://yt3.example/${id}.jpg"></head>
    <body><script>var x = {"vanityChannelUrl":"http://www.youtube.com/${handle}"};</script>
    <script>var ytInitialData = ${JSON.stringify(data)};</script></body></html>`;
}

const listCard = (listId, title, badge, contentType = 'LOCKUP_CONTENT_TYPE_PLAYLIST') => ({
  lockupViewModel: {
    contentId: listId,
    contentType,
    metadata: { lockupMetadataViewModel: { title: { content: title } } },
    contentImage: {
      collectionThumbnailViewModel: {
        primaryThumbnail: {
          thumbnailViewModel: {
            image: { sources: [{ url: 'https://i.ytimg.com/small.jpg' }, { url: 'https://i.ytimg.com/big.jpg' }] },
            overlays: [{ thumbnailOverlayBadgeViewModel: { thumbnailBadges: [{ thumbnailBadgeViewModel: { text: badge } }] } }],
          },
        },
      },
    },
  },
});

const atomFeed = (ns) =>
  `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>Atom</title>${ns
    .map((n) => `<entry><yt:videoId>${vid(n)}</yt:videoId><title>Lesson ${n}</title><link rel="alternate" href="https://www.youtube.com/watch?v=${vid(n)}"/></entry>`)
    .join('')}</feed>`;

/* ---------- The module ---------- */

/** Replaces the network methods. An answer is a body, `{ status }`, or an error to throw. */
function answerFromTable(fetcher, answers) {
  const calls = [];
  const reply = async (key, unavailable) => {
    calls.push(key);
    const answer = typeof answers[key] === 'function' ? await answers[key]() : answers[key];
    if (answer === undefined) throw new Error(`Unexpected request: ${key}`);
    if (answer instanceof Error) throw answer;
    if (answer.status === 404) throw unavailable();
    if (answer.status) throw new HttpException({ code: 'youtube_unreachable', message: `YouTube returned ${answer.status}.` }, 503);
    return answer;
  };
  Object.assign(fetcher, {
    isLiveDisabled: () => false,
    hasRoomForLongRead: () => true,
    postInnertube: (_endpoint, payload, _key, unavailable) =>
      reply(payload.continuation || (payload.params ? `${payload.browseId}:${payload.params}` : payload.browseId) || payload.playlistId, unavailable),
    getYoutube: (url, _key, unavailable) => reply(url, unavailable),
    getFeed: (url) => reply(url),
  });
  return calls;
}

async function startContentPlus() {
  const app = await NestFactory.create(loadPlus('module').ContentPlusModule, { logger: false });
  await app.init();
  const get = (name, exported) => app.get(loadPlus(name)[exported]);
  const answers = {};
  const fetcher = get('fetch.service', 'ContentPlusFetchService');
  const sqlite = app.get(load('core/database/sqlite.service.js').SqliteService);
  const sync = get('sync.service', 'ContentPlusSyncService');
  return {
    app,
    answers,
    calls: answerFromTable(fetcher, answers),
    fetcher,
    sqlite,
    sync,
    service: get('service', 'ContentPlusService'),
    repo: get('repository', 'ContentPlusRepository'),
    progress: get('progress.repository', 'ContentPlusProgressRepository'),
    events: get('events', 'ContentPlusEvents'),
    addUser(id) {
      sqlite.db
        .prepare(`INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, 'h', ?)`)
        .run(id, `${id}@example.com`, id, new Date().toISOString());
    },
    async settled(id) {
      await sync.job(id).running;
      return sync.job(id);
    },
    async close() {
      await app.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

/** Runs tests in order and stops at the first failure, because later ones build on earlier ones. */
function createRunner(title) {
  let passed = 0;
  // Counts as failed until the end is reached, so a test that waits forever cannot pass by going quiet.
  process.exitCode = 1;
  return {
    async test(name, fn) {
      try {
        await fn();
      } catch (err) {
        console.error(`FAILED: ${name}\n`, err);
        throw err;
      }
      passed += 1;
      console.log(`  ✓ ${name}`);
    },
    summary() {
      process.exitCode = 0;
      console.log(`\n${title}: ${passed} tests passed.\n`);
    },
  };
}

const statusCode = (work) => Promise.resolve().then(work).then(() => 200, (err) => err.getStatus?.() || err);
const errorCode = (work) => Promise.resolve().then(work).then(() => 'ok', (err) => err.getResponse?.().code || String(err.message));

module.exports = {
  atomFeed, channelHtml, createRunner, errorCode, firstPage, listCard, load, loadPlus, more, nextPage, row, startContentPlus,
  statusCode, tmpDir, vid,
};
