#!/usr/bin/env node
/**
 * Flaptap — Study Radar list sources (100% offline, zero network calls)
 * Playlists, albums, mixes, and imported private lists: link taxonomy, page parsing,
 * order mirroring, pruning safety, import merging, and user isolation.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dist = path.resolve(process.env.FLAPTAP_DIST || path.join(__dirname, '../backend/dist'));
const load = (file) => require(path.join(dist, file));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-lists-test-'));
process.env.FLAPTAP_SQLITE_PATH = path.join(tmpDir, 'test.sqlite');
process.env.FLAPTAP_LIVE_TRANSCRIPTS = 'off';

const { parseYoutubeListRef, describeSource, resolveContentScope } = load('modules/channels/channels.lists.js');
const { ChannelsPlaylistService, parsePlaylistPage, extractPlaylistMeta } = load('modules/channels/channels.playlist.service.js');
const { ChannelsDiscoveryService } = load('modules/channels/channels.discovery.service.js');
const { ChannelsRepository } = load('modules/channels/channels.repository.js');
const { ChannelsService } = load('modules/channels/channels.service.js');
const { SqliteService } = load('core/database/sqlite.service.js');
const listImport = require('../frontend/channels/list-import.js');

const PL = 'PLshadowing1234567890';
const vid = (n) => `video${String(n).padStart(6, '0')}`;

/* ---------- YouTube response builders ---------- */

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

/** Stands in for ChannelsYoutubeService: answers from a queue and records every request. */
function fakeYoutube(answers) {
  const calls = [];
  return {
    calls,
    answers,
    async postInnertube(endpoint, payload) {
      calls.push({ endpoint, payload });
      const key = payload.continuation || payload.browseId || payload.playlistId;
      const answer = typeof answers === 'function' ? answers(key) : answers[key];
      if (answer === undefined) throw new Error(`Unexpected YouTube request: ${key}`);
      const status = answer.status || 200;
      return { ok: status < 400, status, json: async () => answer };
    },
  };
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`✅ PASSED: ${name}`);
  } catch (err) {
    console.error(`❌ FAILED: ${name}\n`, err);
    process.exitCode = 1;
    throw err;
  }
}

async function main() {
  const sqlite = new SqliteService();
  const addUser = sqlite.db.prepare(`INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, 'h', ?)`);
  addUser.run('u1', 'u1@example.com', 'User 1', new Date().toISOString());
  addUser.run('u2', 'u2@example.com', 'User 2', new Date().toISOString());
  const repo = new ChannelsRepository(sqlite);
  const discovery = new ChannelsDiscoveryService(null, null);
  const serviceWith = (youtube) => new ChannelsService(repo, discovery, youtube, sqlite, {}, {});
  const settled = async (service, id) => {
    for (let i = 0; i < 200; i += 1) {
      const sync = service.getSyncState(id);
      if (sync.state !== 'running') return sync;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('Sync never settled.');
  };
  const titles = (id, user = 'u1') => repo.getChannelDetail(user, id, { limit: 96 }).videos.map((v) => v.title);

  await test('every YouTube list type is recognized with the right access', () => {
    const cases = [
      [`https://www.youtube.com/playlist?list=${PL}&si=abc`, 'playlist', 'live'],
      [`https://www.youtube.com/watch?v=${vid(1)}&list=${PL}&index=4`, 'playlist', 'live'],
      [`https://youtu.be/${vid(1)}?list=${PL}`, 'playlist', 'live'],
      [`https://music.youtube.com/playlist?list=OLAK5uy_abcdefghijklmnop`, 'album', 'live'],
      [`m.youtube.com/playlist?list=${PL}`, 'playlist', 'live'],
      [PL, 'playlist', 'live'],
      ['https://www.youtube.com/playlist?list=UU1234567890123456789012', 'uploads', 'live'],
      ['https://www.youtube.com/playlist?list=UUSH1234567890123456789012', 'shorts', 'live'],
      ['https://www.youtube.com/playlist?list=UULF1234567890123456789012', 'videos', 'live'],
      ['https://www.youtube.com/playlist?list=UULV1234567890123456789012', 'live', 'live'],
      ['https://www.youtube.com/playlist?list=FL1234567890123456789012', 'favorites', 'live'],
      ['https://music.youtube.com/playlist?list=RDCLAK5uy_abcdefghijklmnop', 'playlist', 'live'],
      [`https://www.youtube.com/watch?v=${vid(1)}&list=RD${vid(1)}`, 'mix', 'mix'],
      ['https://www.youtube.com/playlist?list=WL', 'watch_later', 'personal'],
      [`https://www.youtube.com/watch?v=${vid(1)}&list=WL&index=2`, 'watch_later', 'personal'],
      ['https://www.youtube.com/playlist?list=LL', 'liked', 'personal'],
      ['https://music.youtube.com/playlist?list=LM', 'liked', 'personal'],
      ['https://www.youtube.com/feed/history', 'history', 'personal'],
    ];
    for (const [url, listType, access] of cases) {
      const ref = parseYoutubeListRef(url);
      assert.ok(ref, url);
      assert.deepStrictEqual([ref.listType, ref.access], [listType, access], url);
    }
    for (const notList of ['@PlanetEnglish', 'PlanetEnglish', 'https://www.youtube.com/@mkbhd/videos', 'https://evil.com/playlist?list=PLx1234567890', 'https://notyoutube.com/?list=WL', '']) {
      assert.strictEqual(parseYoutubeListRef(notList), null, notList);
    }
    assert.strictEqual(parseYoutubeListRef(`https://www.youtube.com/playlist?list=RD${vid(7)}`).seedVideoId, vid(7));
  });

  await test('a stored source is described without extra columns, including legacy playlist rows', () => {
    assert.strictEqual(resolveContentScope('shorts', 'YouTube Playlist'), 'playlist');
    assert.strictEqual(resolveContentScope('videos', 'YouTube'), 'videos');
    assert.strictEqual(resolveContentScope('nonsense'), 'shorts');
    assert.strictEqual(describeSource('collection', 'https://www.youtube.com/playlist?list=WL').listLabel, 'Watch Later');
    assert.strictEqual(describeSource('collection', '').canSync, false);
    assert.strictEqual(describeSource('shorts', 'https://www.youtube.com/@x/shorts').sourceKind, 'creator');
  });

  await test('playlist pages keep order, skip hidden videos, and ignore the recommendations token', () => {
    const page = parsePlaylistPage(
      firstPage([
        row(1),
        row(2, { title: { runs: [{ text: '[Private video]' }] } }),
        row(3, { isPlayable: false }),
        row(4, { navigationEndpoint: { reelWatchEndpoint: {}, commandMetadata: { webCommandMetadata: { url: `/shorts/${vid(4)}` } } } }),
        row(1),
        more('PAGE_2'),
      ]),
    );
    assert.deepStrictEqual(page.items.map((v) => v.videoId), [vid(1), vid(4)]);
    assert.deepStrictEqual(page.items.map((v) => v.isShort), [false, true]);
    assert.strictEqual(page.items[0].durationSeconds, 125);
    assert.strictEqual(page.continuation, 'PAGE_2');
    assert.strictEqual(parsePlaylistPage(firstPage([row(1)])).continuation, '', 'recommendation shelf must not be followed');
  });

  await test('the newer lockup layout is parsed, including its header', () => {
    const lockup = (n, contentType = 'LOCKUP_CONTENT_TYPE_VIDEO') => ({
      lockupViewModel: {
        contentId: vid(n),
        contentType,
        metadata: { lockupMetadataViewModel: { title: { content: `Lesson ${n}` } } },
        contentImage: {
          thumbnailViewModel: {
            image: { sources: [{ url: 'https://i.ytimg.com/a.jpg' }] },
            overlays: [{ thumbnailOverlayBadgeViewModel: { thumbnailBadges: [{ thumbnailBadgeViewModel: { text: '1:02:03' } }] } }],
          },
        },
      },
    });
    const json = {
      header: {
        pageHeaderRenderer: {
          pageTitle: 'New layout',
          content: {
            pageHeaderViewModel: {
              metadata: {
                contentMetadataViewModel: {
                  metadataRows: [
                    { metadataParts: [{ avatarStack: { avatarStackViewModel: { text: { content: 'by Abdallah' } } } }] },
                    { metadataParts: [{ text: { content: 'Playlist' } }, { text: { content: '1,204 videos' } }] },
                  ],
                },
              },
            },
          },
        },
      },
      contents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [lockup(1), lockup(2, 'LOCKUP_CONTENT_TYPE_PLAYLIST')] } }, more('NEXT')] } },
    };
    const page = parsePlaylistPage(json);
    assert.deepStrictEqual(page.items.map((v) => [v.title, v.durationSeconds]), [['Lesson 1', 3723]]);
    assert.strictEqual(page.continuation, 'NEXT');
    const meta = extractPlaylistMeta(json);
    assert.deepStrictEqual([meta.title, meta.ownerName, meta.totalCount], ['New layout', 'Abdallah', 1204]);
  });

  let playlistId = '';
  const answers = {};
  const youtube = fakeYoutube(answers);
  const service = serviceWith(youtube);

  await test('following a playlist keeps its own order and loads later pages in the background', async () => {
    answers[`VL${PL}`] = firstPage([row(1), row(2), more('P2')], { total: 4 });
    answers.P2 = nextPage([row(3), row(4)]);
    // The old UI always sent a creator scope; the link must win.
    const created = await service.createChannel('u1', { sourceUrl: `https://www.youtube.com/watch?v=${vid(2)}&list=${PL}`, contentScope: 'shorts' });
    playlistId = created.id;
    assert.deepStrictEqual(
      [created.title, created.creator, created.handle, created.sourceKind, created.listLabel, created.queueDirection],
      ['English Shadowing', 'Abdallah', '@abdallah', 'playlist', 'Playlist', 'oldest_first'],
    );
    assert.strictEqual(created.videos.length, 2);
    assert.strictEqual((await settled(service, playlistId)).state, 'done');
    assert.deepStrictEqual(titles(playlistId), ['Lesson 1', 'Lesson 2', 'Lesson 3', 'Lesson 4']);
    assert.ok(youtube.calls.every((c) => c.payload.continuation !== 'RECOMMENDED_SHELF'));
    assert.strictEqual(repo.getChannelDetail('u1', playlistId).upNextVideo.title, 'Lesson 1');
  });

  await test('adding the same playlist again reopens it instead of duplicating it', async () => {
    const again = await service.createChannel('u1', { sourceUrl: `https://youtube.com/playlist?list=${PL}&si=x` });
    assert.strictEqual(again.id, playlistId);
    assert.strictEqual(again.alreadyFollowed, true);
    assert.strictEqual(repo.listChannels('u1').length, 1);
    await settled(service, playlistId);
  });

  await test('sync mirrors reordering, additions, and removals but never drops touched or manual videos', async () => {
    const byTitle = Object.fromEntries(repo.getChannelDetail('u1', playlistId).videos.map((v) => [v.title, v.id]));
    service.toggleItem('u1', playlistId, byTitle['Lesson 2'], { checkAll: true });
    repo.updateVideoNotes('u1', playlistId, byTitle['Lesson 3'], 'my note');
    service.addVideos('u1', playlistId, { batchUrlsText: `https://www.youtube.com/watch?v=${vid(90)} Manual link` });

    // Lesson 1, 2, 3 left the playlist; 4 moved below a new video.
    answers[`VL${PL}`] = firstPage([row(5), row(4)]);
    await service.syncChannel('u1', playlistId);
    const sync = await settled(service, playlistId);
    assert.deepStrictEqual([sync.state, sync.addedCount, sync.removedCount], ['done', 1, 1]);
    assert.deepStrictEqual(titles(playlistId), ['Lesson 5', 'Lesson 4', 'Lesson 2', 'Lesson 3', 'Manual link']);
    const detail = repo.getChannelDetail('u1', playlistId);
    assert.strictEqual(detail.videos.find((v) => v.title === 'Lesson 2').status, 'done');
    assert.strictEqual(detail.stats.totalVideos, 5);
  });

  await test('a truncated or failed read never prunes', async () => {
    const before = titles(playlistId);
    answers[`VL${PL}`] = firstPage([row(5)], { total: 40 });
    await service.syncChannel('u1', playlistId);
    assert.strictEqual((await settled(service, playlistId)).removedCount, 0);
    assert.strictEqual(titles(playlistId).length, before.length);

    answers[`VL${PL}`] = { status: 500 };
    await service.syncChannel('u1', playlistId);
    assert.strictEqual((await settled(service, playlistId)).state, 'paused');
    assert.strictEqual(titles(playlistId).length, before.length);

    answers[`VL${PL}`] = { alerts: [{ alertRenderer: { type: 'ERROR', text: { simpleText: 'This playlist is private.' } } }] };
    await service.syncChannel('u1', playlistId);
    const sync = await settled(service, playlistId);
    assert.strictEqual(sync.state, 'error');
    assert.match(sync.error, /private/);
    assert.strictEqual(titles(playlistId).length, before.length);
  });

  await test('private, missing, and personal lists fail with a usable reason and save nothing', async () => {
    const count = repo.listChannels('u1').length;
    const codeOf = (promise) => promise.then(() => 'saved', (err) => err.getResponse().code);
    answers.VLPLprivate1234567890 = { alerts: [{ alertRenderer: { type: 'ERROR', text: { simpleText: 'This playlist is private.' } } }] };
    answers.VLPLmissing1234567890 = { status: 404 };
    assert.strictEqual(await codeOf(service.createChannel('u1', { sourceUrl: 'https://www.youtube.com/playlist?list=PLprivate1234567890' })), 'playlist_unavailable');
    assert.strictEqual(await codeOf(service.createChannel('u1', { sourceUrl: 'https://www.youtube.com/playlist?list=PLmissing1234567890' })), 'playlist_unavailable');
    const calls = youtube.calls.length;
    assert.strictEqual(await codeOf(service.createChannel('u1', { sourceUrl: 'https://www.youtube.com/playlist?list=WL' })), 'personal_list');
    assert.strictEqual(youtube.calls.length, calls, 'personal lists must not reach YouTube');
    for (const broken of [
      'https://www.youtube.com/playlist?list=WLhttps://www.youtube.com/playlist?list=PLabcdefghijklmn',
      'https://www.youtube.com/playlist',
      'https://www.youtube.com/',
      'https://www.youtube.com/feed/subscriptions',
    ]) {
      assert.strictEqual(await codeOf(service.createChannel('u1', { sourceUrl: broken })), 'unrecognized_link', broken);
    }
    assert.strictEqual(repo.listChannels('u1').length, count);
  });

  await test('a mix is a snapshot that only grows', async () => {
    const mixUrl = `https://www.youtube.com/watch?v=${vid(1)}&list=RD${vid(1)}`;
    const mix = (ns) => ({
      contents: {
        twoColumnWatchNextResults: {
          playlist: { playlist: { title: 'Mix', contents: ns.map((n) => ({ playlistPanelVideoRenderer: { videoId: vid(n), title: { simpleText: `Lesson ${n}` }, lengthText: { simpleText: '3:20' } } })) } },
        },
      },
    });
    answers[`RD${vid(1)}`] = mix([1, 2]);
    const created = await service.createChannel('u1', { sourceUrl: mixUrl });
    assert.strictEqual(created.listLabel, 'Mix');
    assert.strictEqual(youtube.calls.at(-1).payload.videoId, vid(1));
    answers[`RD${vid(1)}`] = mix([3, 1]);
    await service.syncChannel('u1', created.id);
    await settled(service, created.id);
    assert.deepStrictEqual(titles(created.id), ['Lesson 1', 'Lesson 2', 'Lesson 3']);
  });

  await test('importing Watch Later twice merges in list order and keeps progress', () => {
    const v = (n) => ({ videoId: vid(n), title: `Saved ${n}`, durationSeconds: 60 });
    const first = service.importList('u1', { listType: 'watch_later', videos: [v(1), v(2), { videoId: 'bad' }] });
    assert.deepStrictEqual([first.created, first.addedCount, first.channel.title], [true, 2, 'Watch Later']);
    const id = first.channel.id;
    service.toggleItem('u1', id, first.channel.videos[0].id, { checkAll: true });

    const second = service.importList('u1', { listType: 'watch_later', videos: [v(3), { videoId: vid(1) }] });
    assert.deepStrictEqual([second.created, second.addedCount, second.channel.id], [false, 1, id]);
    assert.deepStrictEqual(titles(id), ['Saved 3', 'Saved 1', 'Saved 2'], 'missing titles must not erase known ones');
    assert.strictEqual(second.channel.stats.completedVideos, 1);
    assert.throws(() => service.importList('u1', { listType: 'liked', videos: [] }), /No YouTube videos/);
  });

  await test('lists are isolated per user', async () => {
    const watchLater = repo.listChannels('u1').find((c) => c.title === 'Watch Later');
    const mine = service.importList('u2', { listType: 'watch_later', videos: [{ videoId: vid(1), title: 'Other user' }] });
    assert.notStrictEqual(mine.channel.id, watchLater.id);
    assert.throws(() => service.importList('u2', { channelId: watchLater.id, videos: [{ videoId: vid(1) }] }), /not found/i);
    assert.throws(() => service.importList('u1', { channelId: playlistId, videos: [{ videoId: vid(1) }] }), /Only imported lists/);
    await assert.rejects(service.syncChannel('u1', watchLater.id), /importing them again/);
  });

  await test('a copied YouTube page becomes an ordered, titled list', () => {
    const cell = (n, index, title, clock) => `
      <a id="thumbnail" href="https://www.youtube.com/watch?v=${vid(n)}&amp;list=WL&amp;index=${index}&amp;pp=x"><span>${clock}</span><span>Now playing</span></a>
      <h3><a id="video-title" href="/watch?v=${vid(n)}&amp;list=WL&amp;index=${index}">${title}</a></h3>
      <a href="/@owner">Owner</a>`;
    const html = `<a href="https://www.youtube.com/watch?v=${vid(1)}&amp;list=WL">Play all</a>
      ${cell(1, 1, 'Don&#39;t &amp; <b>Do</b>', '12:05')}${cell(2, 2, 'اتعلم إنجليزي', '1:00:10')}
      <a href="https://www.youtube.com/watch?v=${vid(50)}">Recommended elsewhere</a>`;
    const parsed = listImport.parse({ html, text: 'ignored' });
    assert.strictEqual(parsed.listType, 'watch_later');
    assert.deepStrictEqual(
      parsed.videos.map((v) => [v.videoId, v.title, v.durationSeconds]),
      [[vid(1), "Don't & Do", 725], [vid(2), 'اتعلم إنجليزي', 3610]],
    );
  });

  await test('Takeout files, plain links, and junk are handled', () => {
    const csv = `معرّف الفيديو,الطابع الزمني\n${vid(1)},2026-01-02T03:04:05+00:00\r\n${vid(2)},2026-01-03T03:04:05+00:00\n${vid(1)},2026-01-04T00:00:00+00:00\n`;
    assert.deepStrictEqual(listImport.parse({ text: csv }).videos.map((v) => v.videoId), [vid(1), vid(2)]);
    const links = `see https://youtu.be/${vid(3)}?t=4, and youtube.com/shorts/${vid(4)}\nhttps://vimeo.com/123`;
    assert.deepStrictEqual(listImport.parse({ text: links }).videos.map((v) => [v.videoId, v.isShort]), [[vid(3), false], [vid(4), true]]);
    assert.deepStrictEqual(listImport.parse({ text: 'https://www.youtube.com/playlist?list=WL' }).videos, []);
    assert.deepStrictEqual(listImport.parse({ html: '<a href="javascript:alert(1)">x</a>&#99999999999;' }).videos, []);
  });

  await test('a large playlist mirrors quickly', () => {
    const videos = Array.from({ length: 5000 }, (_, i) => ({ videoId: vid(1000 + i), title: `Bulk ${i}` }));
    const started = Date.now();
    const { channel } = service.importList('u1', { listType: 'custom', title: 'Bulk', videos });
    assert.strictEqual(channel.stats.totalVideos, 5000);
    service.importList('u1', { channelId: channel.id, videos: videos.slice().reverse() });
    assert.ok(Date.now() - started < 8000, `took ${Date.now() - started}ms`);
  });

  console.log(`\n🎉 Study Radar list tests passed (${passed} tests).\n`);
}

main()
  .catch(() => {
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
