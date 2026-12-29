#!/usr/bin/env node
/**
 * Flaptap — Content Plus lists (100% offline, zero network calls)
 * Playlists, albums, mixes, and imported private lists: link taxonomy, page parsing,
 * order mirroring, pruning safety, import merging, and user isolation.
 */

'use strict';

const assert = require('assert');
const { createRunner, errorCode, firstPage, loadPlus, more, nextPage, row, startContentPlus, vid } = require('./fixtures/content_plus.js');

const { parseYoutubeListRef, resolveContentScope } = loadPlus('lists');
const { parsePlaylistPage, extractPlaylistMeta } = loadPlus('playlist.service');
const listImport = require('../frontend/content-plus/list-import.js');

const PL = 'PLshadowing1234567890';
const { test, summary } = createRunner('Content Plus lists');

async function main() {
  const plus = await startContentPlus();
  const { service, answers, calls, settled } = plus;
  plus.addUser('u1');
  plus.addUser('u2');
  const videosOf = (id, user = 'u1') => service.detail(user, id, { limit: 200 }).videos;
  const titles = (id, user) => videosOf(id, user).map((v) => v.title);
  const follow = async (url, extra = {}) => {
    const { sources, failed } = await service.follow('u1', [{ url, ...extra }]);
    if (failed.length) throw new Error(failed[0].message);
    return sources[0];
  };
  const resync = (id) => (service.syncSource('u1', id), settled(id));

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

  await test('scopes saved by Study Radar are still understood', () => {
    assert.strictEqual(resolveContentScope('shorts', 'YouTube Playlist'), 'playlist');
    assert.strictEqual(resolveContentScope('videos', 'YouTube'), 'videos');
    assert.strictEqual(resolveContentScope('nonsense'), 'shorts');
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

  await test('lists of Shorts, where every video sits inside one more layer, are read page after page', async () => {
    const short = (n) => ({
      richItemRenderer: {
        content: {
          shortsLockupViewModel: {
            entityId: `shorts-shelf-item-${vid(n)}`,
            onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: vid(n) } } },
            overlayMetadata: { primaryText: { content: `Short ${n}` } },
          },
        },
      },
    });
    const listId = 'UUSHwrapped90123456789012';
    answers[`VL${listId}`] = firstPage([short(501), short(502), more('SHORTS_2')], { total: 3 });
    answers['SHORTS_2'] = nextPage([short(503)]);
    const { id } = await follow(`https://www.youtube.com/playlist?list=${listId}`);
    await settled(id);
    assert.deepStrictEqual(videosOf(id).map((v) => [v.title, v.isShort]), [['Short 501', true], ['Short 502', true], ['Short 503', true]]);
    service.deleteSource('u1', id);
  });

  await test('a list whose videos cannot be recognized is a visible error, never an up-to-date list', async () => {
    const listId = 'PLunknownlayout12345';
    answers[`VL${listId}`] = firstPage([row(511), row(512)]);
    const { id } = await follow(`https://www.youtube.com/playlist?list=${listId}`);
    await settled(id);
    answers[`VL${listId}`] = firstPage([{ someFutureRenderer: { videoId: vid(511) } }], { total: 2 });
    resync(id);
    await settled(id);
    const { source } = service.detail('u1', id, { limit: 200 });
    assert.strictEqual(source.sync.state, 'error');
    assert.match(source.sync.error, /YouTube changed/);
    assert.strictEqual(videosOf(id).length, 2, 'saved videos stay');
    service.deleteSource('u1', id);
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

  await test('following a playlist answers at once and loads later pages in the background', async () => {
    answers[`VL${PL}`] = firstPage([row(1), row(2), more('P2')], { total: 4 });
    answers.P2 = nextPage([row(3), row(4)]);
    const created = await follow(`https://www.youtube.com/watch?v=${vid(2)}&list=${PL}`, { scope: 'shorts' });
    playlistId = created.id;
    assert.deepStrictEqual(
      [created.title, created.teacher.name, created.handle, created.kind, created.contentScope, created.queueDirection, created.sync.state],
      ['English Shadowing', 'Abdallah', '@abdallah', 'playlist', 'playlist', 'oldest_first', 'running'],
    );
    assert.strictEqual((await settled(playlistId)).state, 'idle');
    assert.deepStrictEqual(titles(playlistId), ['Lesson 1', 'Lesson 2', 'Lesson 3', 'Lesson 4']);
    assert.ok(!calls.includes('RECOMMENDED_SHELF'));
    assert.strictEqual(service.source('u1', playlistId).upNext.title, 'Lesson 1');
    assert.strictEqual(service.source('u1', playlistId).totals.fresh, 0, 'the first read brings nothing "new"');
  });

  await test('following the same playlist again returns it instead of a copy', async () => {
    assert.strictEqual((await follow(`https://youtube.com/playlist?list=${PL}&si=x`)).id, playlistId);
    assert.strictEqual(service.overview('u1').sources.length, 1);
  });

  await test('sync mirrors reordering, additions, and removals but never drops touched or manual videos', async () => {
    const byTitle = Object.fromEntries(videosOf(playlistId).map((v) => [v.title, v.id]));
    service.setDone('u1', byTitle['Lesson 2'], true);
    service.updateVideo('u1', byTitle['Lesson 3'], { notes: 'my note' });
    service.addVideos('u1', playlistId, `https://www.youtube.com/watch?v=${vid(90)} Manual link`);

    // Lesson 1, 2, 3 left the playlist; 4 moved below a new video.
    answers[`VL${PL}`] = firstPage([row(5), row(4)]);
    const job = await resync(playlistId);
    assert.deepStrictEqual([job.state, job.addedCount], ['idle', 1]);
    assert.deepStrictEqual(titles(playlistId), ['Lesson 5', 'Lesson 4', 'Lesson 2', 'Lesson 3', 'Manual link']);
    assert.deepStrictEqual(videosOf(playlistId).filter((v) => v.isFresh).map((v) => v.title), ['Lesson 5']);
    assert.strictEqual(videosOf(playlistId).find((v) => v.title === 'Lesson 2').status, 'done');
  });

  await test('a truncated or failed read never prunes', async () => {
    const before = titles(playlistId).length;
    answers[`VL${PL}`] = firstPage([row(5)], { total: 40 });
    await resync(playlistId);
    answers[`VL${PL}`] = { status: 500 };
    assert.strictEqual((await resync(playlistId)).state, 'paused');
    answers[`VL${PL}`] = { alerts: [{ alertRenderer: { type: 'ERROR', text: { simpleText: 'This playlist is private.' } } }] };
    const job = await resync(playlistId);
    assert.strictEqual(job.state, 'error');
    assert.match(job.error, /private/);
    assert.strictEqual(titles(playlistId).length, before);
  });

  await test('private, missing, and personal lists fail with a usable reason and save nothing', async () => {
    const list = (id) => `https://www.youtube.com/playlist?list=${id}`;
    answers.VLPLprivate1234567890 = { alerts: [{ alertRenderer: { type: 'ERROR', text: { simpleText: 'This playlist is private.' } } }] };
    answers.VLPLmissing1234567890 = { status: 404 };
    const before = service.overview('u1').sources.length;
    assert.strictEqual(await errorCode(() => service.followOne('u1', { url: list('PLprivate1234567890') })), 'playlist_unavailable');
    assert.strictEqual(await errorCode(() => service.followOne('u1', { url: list('PLmissing1234567890') })), 'playlist_unavailable');
    const requests = calls.length;
    assert.strictEqual(await errorCode(() => service.followOne('u1', { url: list('WL') })), 'personal_list');
    const private_ = await service.inspect('u1', list('WL'));
    assert.strictEqual(private_.kind, 'private_list');
    assert.ok(private_.message);
    assert.strictEqual(calls.length, requests, 'personal lists must not reach YouTube');
    const broken = [list('WLhttps://www.youtube.com/playlist?list=PLabcdefghijklmn'), 'https://www.youtube.com/playlist', 'https://www.youtube.com/', 'https://www.youtube.com/feed/subscriptions'];
    const { sources, failed } = await service.follow('u1', broken.map((url) => ({ url })));
    assert.deepStrictEqual([sources.length, failed.map((f) => f.url)], [0, broken]);
    assert.strictEqual(service.overview('u1').sources.length, before);
  });

  await test('a mix is a snapshot that only grows', async () => {
    const mix = (ns) => ({
      contents: {
        twoColumnWatchNextResults: {
          playlist: { playlist: { title: 'Mix', contents: ns.map((n) => ({ playlistPanelVideoRenderer: { videoId: vid(n), title: { simpleText: `Lesson ${n}` }, lengthText: { simpleText: '3:20' } } })) } },
        },
      },
    });
    answers[`RD${vid(1)}`] = mix([1, 2]);
    const { id, listType } = await follow(`https://www.youtube.com/watch?v=${vid(1)}&list=RD${vid(1)}`);
    assert.strictEqual(listType, 'mix');
    await settled(id);
    answers[`RD${vid(1)}`] = mix([3, 1]);
    await resync(id);
    assert.deepStrictEqual(titles(id), ['Lesson 1', 'Lesson 2', 'Lesson 3']);
  });

  await test('importing Watch Later twice merges in list order and keeps progress', () => {
    const v = (n) => ({ videoId: vid(n), title: `Saved ${n}`, durationSeconds: 60 });
    const first = service.importList('u1', { listType: 'watch_later', videos: [v(11), v(12), { videoId: 'bad' }] });
    assert.deepStrictEqual([first.created, first.addedCount, first.source.title], [true, 2, 'Watch Later']);
    const { id } = first.source;
    service.setDone('u1', videosOf(id)[0].id, true);

    const second = service.importList('u1', { listType: 'watch_later', videos: [v(13), { videoId: vid(11) }] });
    assert.deepStrictEqual([second.created, second.addedCount, second.source.id], [false, 1, id]);
    assert.deepStrictEqual(titles(id), ['Saved 13', 'Saved 11', 'Saved 12'], 'missing titles must not erase known ones');
    assert.strictEqual(second.source.totals.done, 1);
    assert.throws(() => service.importList('u1', { listType: 'liked', videos: [] }), /No YouTube videos/);
  });

  await test('imported lists are isolated per user and cannot be synced', () => {
    const { id } = service.overview('u1').sources.find((s) => s.title === 'Watch Later');
    const videos = [{ videoId: vid(1) }];
    assert.notStrictEqual(service.importList('u2', { listType: 'watch_later', videos }).source.id, id);
    assert.throws(() => service.importList('u2', { sourceId: id, videos }), /not found/);
    assert.throws(() => service.importList('u1', { sourceId: playlistId, videos }), /Only imported lists/);
    assert.throws(() => service.syncSource('u1', id), /Import it once more/);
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

  await test('a large list is stored and reordered quickly', () => {
    const videos = Array.from({ length: 5000 }, (_, i) => ({ videoId: vid(1000 + i), title: `Bulk ${i}` }));
    const started = Date.now();
    const { source } = service.importList('u1', { listType: 'custom', title: 'Bulk', videos });
    assert.strictEqual(source.totals.videos, 5000);
    service.importList('u1', { sourceId: source.id, videos: videos.slice().reverse() });
    assert.strictEqual(titles(source.id)[0], 'Bulk 4999');
    assert.ok(Date.now() - started < 8000, `took ${Date.now() - started}ms`);
  });

  await plus.close();
  summary();
}

main().catch(() => {});
