#!/usr/bin/env node
/**
 * Flaptap — Channels Unit Test Suite (100% offline, zero network calls)
 * Verifies:
 *  - YouTube Shorts parser (`parseShortsPage`, `extractChannelMetaFromHtml`, `extractInitialDataFromHtml`)
 *  - `ChannelsRepository` against isolated temp SQLite:
 *    newest-first ordering, `sync` ('newer') top insertion, `load-more` ('older') bottom insertion,
 *    strict child-derived video & channel completion, `upNextVideo` jump-including pagination,
 *    and strict user_id isolation
 *  - `frontend-routes.ts` route resolution for /channels and /channels/:id
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const distRoot = path.resolve(__dirname, '../backend/dist');

const {
  parseShortsPage,
  extractChannelMetaFromHtml,
  extractInitialDataFromHtml,
} = require(path.join(distRoot, 'modules/channels/channels.youtube.service.js'));

const {
  isWorkspacePagePath,
  resolveFrontendEntryFile,
} = require(path.join(distRoot, 'core/config/frontend-routes.js'));

const { SqliteService } = require(path.join(distRoot, 'core/database/sqlite.service.js'));
const { ChannelsRepository } = require(path.join(
  distRoot,
  'modules/channels/channels.repository.js',
));
const { ChannelsDiscoveryService } = require(path.join(
  distRoot,
  'modules/channels/channels.discovery.service.js',
));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✅ PASSED: ${name}`);
  } catch (err) {
    console.error(`❌ FAILED: ${name}`);
    console.error(err);
    process.exit(1);
  }
}

console.log('\n🧪 Running Channels Unit Suite...\n');

test('parseShortsPage extracts shortsLockupViewModel videoId, title, views, thumbnail, and continuation', () => {
  const sampleJson = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              selected: true,
              content: {
                richGridRenderer: {
                  contents: [
                    {
                      richItemRenderer: {
                        content: {
                          shortsLockupViewModel: {
                            onTap: {
                              innertubeCommand: {
                                reelWatchEndpoint: {
                                  videoId: 'abc123XYZ00',
                                  thumbnail: {
                                    thumbnails: [{ url: 'https://i.ytimg.com/vi/abc123XYZ00/frame0.jpg' }],
                                  },
                                },
                              },
                            },
                            overlayMetadata: {
                              primaryText: { content: 'Flap-T in "water"' },
                              secondaryText: { content: '12K views' },
                            },
                          },
                        },
                      },
                    },
                    {
                      continuationItemRenderer: {
                        continuationEndpoint: {
                          continuationCommand: { token: 'CONT_TOKEN_123456' },
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };

  const parsed = parseShortsPage(sampleJson);
  assert.strictEqual(parsed.shorts.length, 1);
  assert.strictEqual(parsed.shorts[0].videoId, 'abc123XYZ00');
  assert.strictEqual(parsed.shorts[0].title, 'Flap-T in "water"');
  assert.strictEqual(parsed.shorts[0].viewsText, '12K views');
  assert.strictEqual(parsed.shorts[0].thumbnailUrl, 'https://i.ytimg.com/vi/abc123XYZ00/frame0.jpg');
  assert.strictEqual(parsed.continuation, 'CONT_TOKEN_123456');
});

test('extractChannelMetaFromHtml & extractInitialDataFromHtml parse channel metadata and JSON safely', () => {
  const html = `
    <html>
      <head>
        <link rel="canonical" href="https://www.youtube.com/channel/UCvn_XCl_mgQmt3sD753zdJA">
        <meta property="og:title" content="Rachel&#39;s English">
        <meta property="og:image" content="https://yt3.googleusercontent.com/avatar=s900">
      </head>
      <body>
        <script>var ytInitialData = {"vanityChannelUrl":"https://www.youtube.com/@rachelsenglish","ok":true};</script>
      </body>
    </html>`;
  const meta = extractChannelMetaFromHtml(html);
  assert.strictEqual(meta.channelId, 'UCvn_XCl_mgQmt3sD753zdJA');
  assert.strictEqual(meta.title, "Rachel's English");
  assert.strictEqual(meta.avatarUrl, 'https://yt3.googleusercontent.com/avatar=s900');
  assert.strictEqual(meta.handle, '@rachelsenglish');

  const data = extractInitialDataFromHtml(html);
  assert.strictEqual(data.ok, true);
});

test('frontend-routes resolves /channels, /channels/:id, and /feeds to index.html', () => {
  assert.strictEqual(isWorkspacePagePath('/channels'), true);
  assert.strictEqual(isWorkspacePagePath('/channels/ch_123'), true);
  assert.strictEqual(isWorkspacePagePath('/feeds'), true);
  assert.strictEqual(resolveFrontendEntryFile('/channels/ch_123'), 'index.html');
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-channels-test-'));
const dbPath = path.join(tmpDir, 'test.sqlite');
process.env.FLAPTAP_SQLITE_PATH = dbPath;
process.env.FLAPTAP_LIVE_TRANSCRIPTS = 'off';

try {
  const sqlite = new SqliteService();
  const now = new Date().toISOString();
  sqlite.db
    .prepare(
      `INSERT INTO users (id, email, name, password_hash, created_at)
       VALUES (?, ?, ?, 'h', ?)`,
    )
    .run('u1', 'u1@example.com', 'User 1', now);
  sqlite.db
    .prepare(
      `INSERT INTO users (id, email, name, password_hash, created_at)
       VALUES (?, ?, ?, 'h', ?)`,
    )
    .run('u2', 'u2@example.com', 'User 2', now);

  const repo = new ChannelsRepository(sqlite);
  const discovery = new ChannelsDiscoveryService(null, null);

  let createdChannelId = '';

  test('ChannelsRepository maintains newest-first order across initial, sync newer, and load-more older', () => {
    const initial = discovery.parseVideosInput({
      videos: [
        { sourceUrl: 'https://www.youtube.com/shorts/vid00000003', title: 'Newest initial #3' },
        { sourceUrl: 'https://www.youtube.com/shorts/vid00000002', title: 'Middle initial #2' },
        { sourceUrl: 'https://www.youtube.com/shorts/vid00000001', title: 'Oldest initial #1' },
      ],
    });
    const ch = repo.createChannel('u1', {
      handle: '@Creator',
      title: 'Creator',
      creator: 'Creator',
      platform: 'YouTube Shorts',
      sourceUrl: 'https://www.youtube.com/@Creator/shorts',
      youtubeChannelId: 'UC1234567890123456789012',
      shortsContinuation: 'TOK1',
      hasMoreShorts: true,
      newestFirstEntries: true,
      videos: initial,
    });
    createdChannelId = ch.id;

    assert.deepStrictEqual(
      ch.videos.map((v) => v.videoId),
      ['vid00000003', 'vid00000002', 'vid00000001'],
    );
    assert.strictEqual(ch.upNextVideo.videoId, 'vid00000003');
    assert.strictEqual(ch.hasMoreShorts, true);

    // Simulate "Sync latest" bringing brand-new vid00000004 + duplicate vid00000003
    const syncEntries = discovery.parseVideosInput({
      videos: [
        { sourceUrl: 'https://www.youtube.com/shorts/vid00000004', title: 'Brand New #4' },
        { sourceUrl: 'https://www.youtube.com/shorts/vid00000003', title: 'Newest initial #3' },
      ],
    });
    const syncRes = repo.insertVideosIntoChannel('u1', ch.id, syncEntries, 'newer');
    assert.strictEqual(syncRes.addedCount, 1);
    assert.strictEqual(syncRes.skippedDuplicatesCount, 1);

    // Simulate "Load older" bringing vid00000000 below #1
    const olderEntries = discovery.parseVideosInput({
      videos: [
        { sourceUrl: 'https://www.youtube.com/shorts/vid00000000', title: 'Even Older #0' },
      ],
    });
    const olderRes = repo.insertVideosIntoChannel('u1', ch.id, olderEntries, 'older');
    assert.strictEqual(olderRes.addedCount, 1);

    const detail = repo.getChannelDetail('u1', ch.id, { limit: 20 });
    assert.deepStrictEqual(
      detail.videos.map((v) => v.videoId),
      ['vid00000004', 'vid00000003', 'vid00000002', 'vid00000001', 'vid00000000'],
    );
  });

  test('Strict derived completion + auto UpNext pagination across >48 videos + user_id isolation', () => {
    // Add 55 more older videos so we can mark top 50 done and test auto-inclusion of #51
    const batch = [];
    for (let i = 10; i < 65; i++) {
      batch.push({
        sourceUrl: `https://www.youtube.com/shorts/oldvid${String(i).padStart(5, '0')}`,
        title: `Older ${i}`,
      });
    }
    repo.insertVideosIntoChannel('u1', createdChannelId, discovery.parseVideosInput({ videos: batch }), 'older');

    const full = repo.getChannelDetail('u1', createdChannelId, { limit: 100 });
    assert.strictEqual(full.stats.totalVideos, 60);

    // Complete first 50 videos
    for (let i = 0; i < 50; i++) {
      const vid = full.videos[i];
      repo.updateVideoItems('u1', createdChannelId, vid.id, (items) =>
        items.map((it) => ({ ...it, completed: true })),
      );
    }

    // Default getChannelDetail (limit=48, no page) must expand to include Up Next (#51)!
    const opened = repo.getChannelDetail('u1', createdChannelId, { limit: 48 });
    assert.strictEqual(opened.stats.completedVideos, 50);
    assert.strictEqual(opened.upNextVideo.queueOrderNumber, 51);
    assert.ok(opened.videos.some((v) => v.id === opened.upNextVideo.id));

    // User 2 cannot read User 1's channel
    assert.strictEqual(repo.getChannelDetail('u2', createdChannelId), null);
    assert.strictEqual(repo.listChannels('u2').length, 0);
  });

  sqlite.onModuleDestroy();
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`\n🎉 Channels unit tests passed (${passed} tests).\n`);
