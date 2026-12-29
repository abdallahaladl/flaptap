#!/usr/bin/env node
/**
 * Flaptap — Content Plus (100% offline, zero network calls)
 * The move from Study Radar, watch progress, links, channels, sync, freshness, live events, the HTTP
 * routes, and the preview the studio opens.
 */

'use strict';

const assert = require('assert');
const {
  atomFeed, channelHtml, createRunner, errorCode, firstPage, listCard, load, loadPlus, more, nextPage, row, startContentPlus,
  statusCode, vid,
} = require('./fixtures/content_plus.js');

const { HttpException } = require('../backend/node_modules/@nestjs/common');
const { isWorkspacePagePath, resolveFrontendEntryFile } = load('core/config/frontend-routes.js');
const { AuthService } = load('modules/auth/auth.service.js');
const { VocabularyService } = load('modules/vocabulary/vocabulary.service.js');
const { HistoryRepository } = load('core/database/history.repository.js');
const { MediaHubService } = load('modules/tracks/media-hub/media-hub.service.js');
const { mergeRanges } = loadPlus('progress.repository');
const { describeLink, parseVideoLines, videoIdentity } = loadPlus('links');
const { parseChannelPage, parseCollectionsPage } = loadPlus('channel.service');
const { parseRssFeedXml, parseYtDlpFlatPlaylistJson } = loadPlus('feeds.service');
const { ContentPlusFreshnessService } = loadPlus('freshness.service');
const { migrateStudyRadar } = loadPlus('migration');

const MINUTE = 60_000;
const UC = 'UC1234567890123456789012';
const partOf = (prefix) => `VL${prefix}${UC.slice(2)}`;
const { test, summary } = createRunner('Content Plus');

async function main() {
  const plus = await startContentPlus();
  const { app, answers, calls, sqlite, service, repo, progress, events, sync, fetcher, settled } = plus;
  ['u1', 'u2', 'u3'].forEach(plus.addUser);

  const videosOf = (id, user = 'u1') => service.detail(user, id, { limit: 200 }).videos;
  const list = (title, ...ns) =>
    service.importList('u1', { title, videos: ns.map((n) => ({ videoId: vid(n), title: `Lesson ${n}`, durationSeconds: 100 })) }).source.id;
  const watch = (n, ranges, extra = {}) =>
    service.saveProgress('u1', { videoId: vid(n), position: ranges.at(-1)?.[1] || 0, duration: 100, ranges, ...extra });
  const follow = async (user, item) => {
    const { sources, failed } = await service.follow(user, [item]);
    assert.deepStrictEqual(failed, []);
    return sources[0];
  };

  /* ---------- Links ---------- */

  await test('links are read as what they are, and old plain channel names are not replaced by a placeholder', () => {
    const cases = [
      ['https://www.youtube.com/@Name/playlists', 'channel', '/@Name', 'playlists'],
      ['https://www.youtube.com/@Name/streams', 'channel', '/@Name', 'live'],
      ['youtube.com/@Name/courses', 'channel', '/@Name', 'courses'],
      ['@Name', 'channel', '/@Name', ''],
      ['https://www.youtube.com/name', 'channel', '/name', ''],
      ['https://www.youtube.com/c/Name/videos', 'channel', '/c/Name', 'videos'],
      [`https://www.youtube.com/channel/${UC}`, 'channel', `/channel/${UC}`, ''],
    ];
    for (const [url, type, path, part] of cases) assert.deepStrictEqual(describeLink(url), { type, path, part }, url);
    const video = (url) => (({ type, isShort }) => [type, isShort])(describeLink(url));
    assert.deepStrictEqual(video(`https://youtu.be/${vid(1)}`), ['video', false]);
    assert.deepStrictEqual(video(`https://www.youtube.com/shorts/${vid(1)}`), ['video', true]);
    assert.deepStrictEqual([describeLink('https://www.tiktok.com/@lucy').type, describeLink('https://www.tiktok.com/@lucy').handle], ['creator', '@lucy']);
    assert.strictEqual(describeLink('https://feeds.simplecast.com/54nAGcIl').type, 'feed');
    for (const bad of ['', 'hello world', 'http://127.0.0.1/feed.xml', 'https://www.youtube.com/feed/subscriptions']) {
      assert.strictEqual(describeLink(bad).type, 'unsupported', bad);
    }
    assert.strictEqual(videoIdentity({ url: `https://youtu.be/${vid(4)}?t=3` }).videoKey, videoIdentity({ videoId: vid(4) }).videoKey);
  });

  await test('pasted lines keep their titles', () => {
    const lines = parseVideoLines(`https://youtu.be/${vid(1)} | One\n[Two](https://youtu.be/${vid(2)})\nThree https://youtu.be/${vid(3)}\n${vid(4)}`);
    assert.deepStrictEqual(lines.map((l) => l.title), ['One', 'Two', 'Three', undefined]);
  });

  await test('feeds keep real durations and never invent a date', () => {
    const feed = parseRssFeedXml(
      `<rss><channel><title>Tech Daily</title><item><title>Ep 1</title><enclosure url="https://cdn.example.com/1.mp3" type="audio/mpeg"/><itunes:duration>2:15:30</itunes:duration></item></channel></rss>`,
      'https://cdn.example.com/feed.xml',
    );
    assert.deepStrictEqual([feed.title, feed.entries[0].durationSeconds, feed.entries[0].publishedAt || ''], ['Tech Daily', 8130, '']);
    const clips = parseYtDlpFlatPlaylistJson(
      JSON.stringify({ title: 'Creator', entries: [{ id: '9', webpage_url: 'https://www.tiktok.com/@c/video/9', title: 'Clip', duration: 42 }] }),
      'TikTok',
    );
    assert.deepStrictEqual(clips.entries.map((e) => [e.title, e.durationSeconds]), [['Clip', 42]]);
  });

  await test('page addresses resolve to the app, old ones included', () => {
    for (const path of ['/plus', '/plus/ch_1', '/radar', '/radar/ch_1', '/channels', '/channels/ch_1', '/feeds']) {
      assert.strictEqual(isWorkspacePagePath(path), true, path);
      assert.strictEqual(resolveFrontendEntryFile(path), 'index.html', path);
    }
  });

  /* ---------- Progress ---------- */

  await test('ranges join into the time really covered', () => {
    assert.deepStrictEqual(mergeRanges([[50, 60], [0, 10], [5, 20], [20.3, 30]]), [[0, 30], [50, 60]]);
    const many = Array.from({ length: 300 }, (_, i) => [i * 10, i * 10 + (i < 150 ? 1 : 5)]);
    const kept = mergeRanges(many);
    assert.strictEqual(kept.length, 200);
    assert.strictEqual(kept.filter(([a, b]) => b - a === 5).length, 150, 'the longest ranges must survive');
  });

  const listA = list('List A', 1, 2, 3);
  const listB = list('List B', 1, 4);

  await test('skipping ahead does not count as watching', () => {
    const res = watch(1, [[0, 5]], { position: 97 });
    assert.deepStrictEqual(res, { status: 'progress', watchedPct: 5, positionSeconds: 97, done: false, justCompleted: false });
    assert.strictEqual(watch(1, [[95, 100]]).watchedPct, 10);
  });

  await test('watching the same part again adds nothing', () => {
    assert.strictEqual(watch(1, [[0, 5], [0, 5]]).watchedPct, 10);
  });

  await test('crossing 90 percent completes a video once, in every list that has it', () => {
    assert.deepStrictEqual([watch(1, [[5, 84]]).watchedPct, watch(1, []).done], [89, false]);
    const res = watch(1, [[84, 90]]);
    assert.deepStrictEqual([res.watchedPct, res.done, res.justCompleted], [95, true, true]);
    assert.strictEqual(watch(1, [[90, 95]]).justCompleted, false);
    assert.deepStrictEqual([listA, listB].map((id) => videosOf(id)[0].status), ['done', 'done']);
    const { mode, n } = sqlite.db.prepare('SELECT mode, COUNT(*) AS n FROM practice_logs').get();
    assert.deepStrictEqual([mode, n], ['channels', 1], 'one practice entry for the streak');
  });

  await test('unchecking by hand sticks while the video plays on, until it is reset', () => {
    const { video, next } = service.setDone('u1', videosOf(listA)[0].id, false);
    assert.deepStrictEqual([video.status, video.watchedPct], ['progress', 100]);
    assert.ok(next);
    assert.strictEqual(watch(1, [[0, 100]]).done, false);
    service.resetSource('u1', listA);
    assert.deepStrictEqual([videosOf(listA)[0].status, videosOf(listB)[0].watchedPct], ['new', 0]);
    assert.strictEqual(watch(1, [[0, 100]]).justCompleted, true);
  });

  await test('totals per source follow its videos, and overall totals count a shared video once', () => {
    watch(2, [[0, 40]]);
    const { totals, status } = service.source('u1', listA);
    assert.deepStrictEqual(totals, {
      videos: 3, done: 1, inProgress: 1, remaining: 2, fresh: 0, secondsTotal: 300, secondsWatched: 140, secondsLeft: 160, completionPct: 33.3,
    });
    assert.strictEqual(status, 'progress');
    const overview = service.overview('u1');
    assert.deepStrictEqual([overview.totals.videos, overview.totals.done], [4, 1]);
    assert.strictEqual(overview.sources.reduce((sum, s) => sum + s.totals.videos, 0), 5);
    assert.strictEqual(overview.continue[0].videoId, vid(2), 'the half-watched video comes first');
    videosOf(listA).forEach((video) => service.setDone('u1', video.id, true));
    assert.strictEqual(service.source('u1', listA).status, 'done');
  });

  await test('progress of a video outside every list is kept and joins when it is added', () => {
    assert.strictEqual(service.getProgress('u1', { videoId: vid(70) }), null);
    service.saveProgress('u1', { url: `https://youtu.be/${vid(70)}`, position: 10, duration: 100, ranges: [[0, 10]] });
    assert.strictEqual(service.getProgress('u1', { videoId: vid(70) }).watchedPct, 10);
    service.addVideos('u1', listB, `https://www.youtube.com/watch?v=${vid(70)}`);
    assert.strictEqual(videosOf(listB).at(-1).status, 'progress');
  });

  await test('garbage reports are refused or ignored, never stored as progress', async () => {
    assert.strictEqual(await statusCode(() => service.saveProgress('u1', { position: 1 })), 400);
    const res = service.saveProgress('u1', { videoId: vid(71), position: 'x', duration: -5, ranges: [['a', 2], [9, 1], null, [0, 1e9]] });
    assert.deepStrictEqual([res.watchedPct, res.done], [0, false]);
    assert.ok(service.saveProgress('u1', { videoId: vid(72), position: 5, duration: 10, ranges: [[-50, 5]] }).watchedPct === 50);
  });

  /* ---------- Moving over from Study Radar ---------- */

  await test('the move keeps every done video, note, and Study Bank card, and a second run changes nothing', () => {
    const { db } = sqlite;
    const now = '2026-06-01T10:00:00.000Z';
    const source = db.prepare(
      `INSERT INTO channel_feeds (id, user_id, handle, title, creator, platform, source_url, content_scope, created_at, updated_at)
       VALUES (?, 'u3', '@old', ?, 'Old', 'YouTube Shorts', 'https://www.youtube.com/@old/shorts', 'shorts', ?, ?)`,
    );
    const video = db.prepare(
      `INSERT INTO channel_videos (id, channel_id, user_id, video_key, video_id, source_url, title, status, notes, last_practiced_at, published_at, created_at, updated_at)
       VALUES (?, ?, 'u3', ?, ?, 'https://www.youtube.com/shorts/x', 'Old video', ?, ?, ?, ?, ?, ?)`,
    );
    source.run('old1', 'Old one', now, now);
    source.run('old2', 'Old two', now, now);
    video.run('o1', 'old1', vid(1), vid(1), 'done', 'note', now, '2026-06-01T09:00:00.123Z', now, now);
    video.run('o2', 'old1', vid(2), vid(2), 'new', '', '', '2026-05-01T00:00:00.000Z', now, now);
    video.run('o3', 'old2', vid(1), vid(1), 'new', '', '', '', now, now);
    db.exec(`CREATE TABLE channel_review_items (id TEXT PRIMARY KEY, user_id TEXT, channel_id TEXT, video_id TEXT, kind TEXT, text TEXT, ipa TEXT,
      meaning TEXT, translation TEXT, context_sentence TEXT, start_sec REAL, mastery_level INTEGER, next_review_at TEXT, user_note TEXT, created_at TEXT)`);
    db.prepare(`INSERT INTO channel_review_items VALUES ('r1','u3','old1','o1','phrasal_verb','call it a day','','stop working','','Let us call it a day.',12.5,7,?,'mine',?)`)
      .run('2027-01-01T00:00:00.000Z', now);

    const vocabulary = new VocabularyService(sqlite);
    const snapshot = () => ['video_progress', 'vocabulary_items', 'channel_videos'].map((t) => db.prepare(`SELECT * FROM ${t}`).all());
    migrateStudyRadar(sqlite, vocabulary);
    const first = snapshot();
    migrateStudyRadar(sqlite, vocabulary);
    assert.deepStrictEqual(snapshot(), first);

    const [done] = videosOf('old1', 'u3').filter((v) => v.status === 'done');
    assert.deepStrictEqual([done.videoId, done.notes, done.publishedAt], [vid(1), 'note', '']);
    assert.deepStrictEqual(['old1', 'old2'].map((id) => service.source('u3', id).totals.done), [1, 1]);
    const card = db.prepare(`SELECT * FROM vocabulary_items WHERE user_id = 'u3'`).all();
    assert.strictEqual(card.length, 1);
    assert.deepStrictEqual(
      [card[0].term, card[0].part_of_speech, card[0].video_id, card[0].timestamp_sec, card[0].mastery_level, card[0].next_review_at],
      ['call it a day', 'Phrasal verb', vid(1), 12.5, 4, '2027-01-01T00:00:00.000Z'],
    );
    assert.match(card[0].definition, /stop working.*mine/);

    service.setDone('u3', done.id, false);
    migrateStudyRadar(sqlite, vocabulary);
    assert.strictEqual(service.source('u3', 'old1').totals.done, 0, 'a later start must not undo an uncheck');
    ['old1', 'old2'].forEach((id) => service.deleteSource('u3', id));
  });

  /* ---------- Channels ---------- */

  const channelUrl = 'https://www.youtube.com/@teacher';
  answers[channelUrl] = channelHtml({
    id: UC,
    handle: '@teacher',
    title: 'Teacher &amp; Co',
    tabs: { featured: 'F', videos: 'V', shorts: 'S', playlists: 'PLS', courses: 'CRS' },
  });
  answers[`${UC}:CRS`] = { contents: [listCard('PLcourse00001', 'Grammar course', '12 lessons')] };
  answers[`${UC}:PLS`] = {
    contents: [
      listCard('PLcourse00001', 'Grammar course', '12 videos'),
      listCard('PLlist000001', 'Travel English', '1,204 videos'),
      { gridPlaylistRenderer: { playlistId: 'PLlegacy0001', title: { simpleText: 'Legacy' }, videoCountText: { runs: [{ text: '7' }, { text: ' videos' }] } } },
      more('MORE_LISTS'),
    ],
  };
  answers.MORE_LISTS = nextPage([listCard('PLlist000002', 'Interviews', '5 videos')]);

  await test('a channel page tells who it is and which parts it has', () => {
    const page = parseChannelPage(answers[channelUrl]);
    assert.deepStrictEqual([page.channelId, page.title, page.handle], [UC, 'Teacher & Co', '@teacher']);
    assert.deepStrictEqual(page.tabs, { videos: 'V', shorts: 'S', playlists: 'PLS', courses: 'CRS' });
    assert.strictEqual(parseChannelPage('<html></html>'), null);
  });

  await test('playlist cards are parsed in the new and the old layout', () => {
    const { items, continuation } = parseCollectionsPage(answers[`${UC}:PLS`], 'playlist');
    assert.deepStrictEqual(items.map((i) => [i.title, i.count]), [['Grammar course', 12], ['Travel English', 1204], ['Legacy', 7]]);
    assert.strictEqual(items[0].thumbnailUrl, 'https://i.ytimg.com/big.jpg');
    assert.strictEqual(continuation, 'MORE_LISTS');
  });

  await test('inspecting a channel offers its real parts and lists, and asks YouTube only once', async () => {
    const seen = await service.inspect('u1', `${channelUrl}/playlists`);
    assert.deepStrictEqual([seen.kind, seen.title, seen.message, seen.hasMoreCollections], ['channel', 'Teacher & Co', '', true]);
    assert.deepStrictEqual(seen.options.map((o) => o.key), ['videos', 'shorts', 'all'], 'no Live tab, no Live option');
    assert.deepStrictEqual(seen.collections.map((c) => [c.listId, c.kind]), [
      ['PLcourse00001', 'course'], ['PLlist000001', 'playlist'], ['PLlegacy0001', 'playlist'],
    ].sort((a, b) => Number(b[1] === 'playlist') - Number(a[1] === 'playlist')));
    const requests = calls.length;
    const courses = await service.inspect('u1', `${channelUrl}/courses`);
    assert.strictEqual(courses.collections[0].kind, 'course', 'the part named in the link comes first');
    assert.strictEqual((await service.inspect('u1', `${channelUrl}/shorts`)).options[0].key, 'shorts');
    assert.strictEqual(calls.length, requests);
    assert.strictEqual(service.overview('u1').sources.some((s) => s.kind === 'channel'), false, 'looking must not follow');
  });

  await test('a channel can still be followed when its playlists cannot be read', async () => {
    const id = 'UCbroken90123456789012ab';
    answers['https://www.youtube.com/@broken'] = channelHtml({ id, handle: '@broken', title: 'B', tabs: { videos: 'V', shorts: 'S', playlists: 'P' } });
    answers[`${id}:P`] = { status: 500 };
    const seen = await service.inspect('u1', '@broken');
    assert.deepStrictEqual([seen.options.length, seen.collections.length], [3, 0]);
    assert.match(seen.message, /could not be read/);
  });

  let shorts = '';
  let videos = '';
  await test('each part of a channel is read from its own list', async () => {
    answers[partOf('UUSH')] = firstPage([row(103), row(102), more('S2')], { total: 3 });
    answers.S2 = nextPage([row(101)]);
    answers[partOf('UULF')] = firstPage([row(202, { lengthSeconds: '5400' }), row(201)]);
    shorts = (await follow('u1', { url: channelUrl, scope: 'shorts' })).id;
    videos = (await follow('u1', { url: `${channelUrl}/videos` })).id;
    await Promise.all([settled(shorts), settled(videos)]);
    assert.deepStrictEqual(videosOf(shorts).map((v) => [v.title, v.isShort]), [['Lesson 103', true], ['Lesson 102', true], ['Lesson 101', true]]);
    assert.deepStrictEqual(videosOf(videos).map((v) => [v.title, v.isShort, v.durationSeconds]), [['Lesson 202', false, 5400], ['Lesson 201', false, 125]]);
    assert.ok(videosOf(shorts).every((v) => !v.isFresh));
    const [a, b] = [shorts, videos].map((id) => service.source('u1', id));
    assert.deepStrictEqual([a.kind, a.teacher.key, b.teacher.key], ['channel', UC, UC]);
    assert.strictEqual((await follow('u1', { url: `${channelUrl}/shorts` })).id, shorts);
    const { options } = await service.inspect('u1', channelUrl);
    assert.deepStrictEqual(options.map((o) => o.followedId), [videos, shorts, '']);
  });

  await test('the lists of a followed channel show which ones are followed, and more can be loaded', async () => {
    answers.VLPLcourse00001 = firstPage([row(301), row(302)], { title: 'Grammar course' });
    const requests = calls.length;
    const course = await follow('u1', { url: 'https://www.youtube.com/playlist?list=PLcourse00001' });
    assert.deepStrictEqual([course.kind, course.title, course.teacher.key], ['course', 'Grammar course', UC]);
    await settled(course.id);
    assert.strictEqual(calls.length, requests + 1, 'a list already seen on the channel page needs no look-up');
    const { collections, hasMore } = await service.collections('u1', shorts, false);
    const card = collections.find((c) => c.listId === 'PLcourse00001');
    assert.deepStrictEqual([card.followedId, card.totals.videos, hasMore], [course.id, 2, true]);
    const all = await service.collections('u1', shorts, true);
    assert.deepStrictEqual([all.collections.length, all.hasMore], [4, false]);
    assert.strictEqual(await statusCode(() => service.collections('u1', listA, false)), 400);
  });

  await test('several links are followed at once, and a bad one does not stop the others', async () => {
    answers.VLPLlist000001 = firstPage([row(401)], { title: 'Travel English' });
    const { sources, failed } = await service.follow('u1', [
      { url: 'https://www.youtube.com/playlist?list=PLlist000001' },
      { url: 'https://www.youtube.com/' },
      { url: `https://youtu.be/${vid(5)}` },
      { url: `https://www.youtube.com/shorts/${vid(6)}` },
    ]);
    assert.deepStrictEqual(sources.map((s) => [s.title, s.kind]), [['Travel English', 'playlist'], ['Saved videos', 'list']]);
    assert.deepStrictEqual([sources[1].totals.videos, sources[1].listType], [2, 'saved']);
    assert.strictEqual(failed.length, 1);
    assert.strictEqual(await statusCode(() => service.follow('u1', [])), 400);
    await settled(sources[0].id);
  });

  await test('a removed video does not come back with the next sync, unless it is added by hand', async () => {
    const target = videosOf(shorts).find((v) => v.title === 'Lesson 102');
    service.removeVideo('u1', shorts, target.id);
    answers[partOf('UUSH')] = firstPage([row(104), row(103), row(102), more('S2')], { total: 4 });
    service.syncSource('u1', shorts);
    await settled(shorts);
    assert.deepStrictEqual(videosOf(shorts).map((v) => [v.title, v.isFresh]), [['Lesson 104', true], ['Lesson 103', false], ['Lesson 101', false]]);
    service.addVideos('u1', shorts, `https://www.youtube.com/shorts/${vid(102)} Lesson 102`);
    assert.strictEqual(videosOf(shorts).length, 4);
  });

  await test('the "new" mark goes away when the video is opened', () => {
    const fresh = videosOf(shorts).find((v) => v.isFresh);
    assert.strictEqual(service.source('u1', shorts).totals.fresh, 1);
    const { video, previous, next, preview } = service.open('u1', fresh.id);
    assert.deepStrictEqual([video.isFresh, previous.title, next.title], [false, 'Lesson 102', 'Lesson 103']);
    assert.strictEqual(service.source('u1', shorts).totals.fresh, 0);
    assert.deepStrictEqual(
      [preview.id, preview.videoId, preview.media.mediaKind, preview.sentences, preview.transcriptStatus],
      ['', vid(104), 'youtube', [], 'pending'],
    );
    assert.strictEqual(sqlite.db.prepare('SELECT COUNT(*) AS n FROM lessons').get().n, 0, 'a preview is not saved');
  });

  await test('filters, search, sorting, and the page around a video', () => {
    const id = list('Paged', ...Array.from({ length: 25 }, (_, i) => 500 + i));
    const all = videosOf(id);
    service.setDone('u1', all[3].id, true);
    const query = (q) => service.detail('u1', id, q);
    assert.deepStrictEqual(query({ status: 'done' }).videos.map((v) => v.order), [4]);
    assert.strictEqual(query({ q: 'lesson 510' }).videos[0].videoId, vid(510));
    assert.deepStrictEqual(query({ limit: 10, around: all[17].id }).pagination, { page: 2, limit: 10, totalFiltered: 25, totalPages: 3 });
    assert.strictEqual(query({ sort: 'newest' }).videos.length, 25);
    assert.strictEqual(all.filter((v) => v.isUpNext).length, 1);
    service.updateSource('u1', id, { queueDirection: 'newest_first', title: 'Renamed', isPinned: true });
    assert.strictEqual(service.overview('u1').sources[0].title, 'Renamed');
    assert.strictEqual(videosOf(id)[0].videoId, vid(524));
    service.deleteSource('u1', id);
    assert.strictEqual(service.getProgress('u1', { videoId: vid(503) }).done, true, 'deleting a list keeps what was watched');
  });

  /* ---------- Freshness ---------- */

  let clock = Date.now();
  const freshness = new ContentPlusFreshnessService(repo, sync, events, fetcher, () => clock);
  const tickAfter = async (ms) => {
    clock += ms;
    const before = calls.length;
    await freshness.tick();
    return calls.slice(before);
  };
  const only = (...ids) => {
    for (const { id, canSync } of service.overview('u1').sources) if (canSync && !ids.includes(id)) service.deleteSource('u1', id);
  };

  await test('nothing is asked before a check is due, and an unchanged source costs one request', async () => {
    only(shorts);
    assert.deepStrictEqual(await tickAfter(0), []);
    assert.deepStrictEqual(await tickAfter(59 * MINUTE), [], 'nobody is connected: hourly');
    assert.deepStrictEqual(await tickAfter(2 * MINUTE), [partOf('UUSH')]);
    assert.deepStrictEqual(await tickAfter(MINUTE), []);
  });

  await test('checks come sooner for connected people and soonest for the open source', async () => {
    const leave = events.subscribe('u1', '', () => {});
    assert.deepStrictEqual(await tickAfter(5 * MINUTE), []);
    assert.strictEqual((await tickAfter(5 * MINUTE)).length, 1);
    leave();
    const close = events.subscribe('u1', shorts, () => {});
    assert.strictEqual((await tickAfter(MINUTE)).length, 1);
    assert.strictEqual((await tickAfter(MINUTE / 2)).length, 0);
    close();
  });

  await test('a new upload arrives by itself, marked as new, and is announced', async () => {
    const seen = [];
    const close = events.subscribe('u1', shorts, (event) => seen.push(event));
    const stranger = events.subscribe('u2', '', () => assert.fail('events of another person'));
    answers[partOf('UUSH')] = firstPage([row(105), row(104), row(103), more('S2')], { total: 5 });
    await tickAfter(MINUTE);
    assert.deepStrictEqual([videosOf(shorts)[0].title, videosOf(shorts)[0].isFresh], ['Lesson 105', true]);
    const last = seen.at(-1);
    assert.deepStrictEqual([last.type, last.sourceId, last.added, last.totals.fresh, last.sync.state], ['source', shorts, 1, 1, 'idle']);
    service.setDone('u1', videosOf(shorts)[0].id, true);
    const progressEvent = seen.find((event) => event.type === 'progress');
    assert.deepStrictEqual([progressEvent.videoId, progressEvent.status], [vid(105), 'done']);
    assert.strictEqual(seen.at(-1).totals.fresh, 0);
    close();
    stranger();
  });

  await test('errors wait longer each time and recover', async () => {
    const good = answers[partOf('UUSH')];
    const close = events.subscribe('u1', shorts, () => {});
    answers[partOf('UUSH')] = { status: 500 };
    assert.strictEqual((await tickAfter(MINUTE)).length, 1);
    assert.strictEqual((await tickAfter(MINUTE)).length, 0, 'waits 2 minutes');
    assert.strictEqual((await tickAfter(MINUTE)).length, 1);
    assert.strictEqual((await tickAfter(3 * MINUTE)).length, 0, 'waits 4 minutes');
    assert.strictEqual((await tickAfter(MINUTE)).length, 1);
    answers[partOf('UUSH')] = good;
    assert.strictEqual((await tickAfter(8 * MINUTE)).length, 1);
    assert.strictEqual((await tickAfter(MINUTE)).length, 1, 'back to every minute');
    close();
  });

  await test('a rate limit pauses every check for as long as the guard says', async () => {
    const good = answers[partOf('UUSH')];
    const close = events.subscribe('u1', shorts, () => {});
    answers[partOf('UUSH')] = new HttpException({ code: 'rate_limited', message: 'Slow down.', retryAfterSec: 600 }, 503);
    assert.strictEqual((await tickAfter(MINUTE)).length, 1);
    answers[partOf('UUSH')] = good;
    assert.strictEqual((await tickAfter(9 * MINUTE)).length, 0);
    assert.strictEqual((await tickAfter(MINUTE)).length, 1);
    close();
  });

  await test('one long first read does not hold up other people', async () => {
    let release;
    answers['https://www.youtube.com/@slow'] = channelHtml({ id: 'UCslow567890123456789012', handle: '@slow', title: 'Slow', tabs: { videos: 'V' } });
    answers.VLUULFslow567890123456789012 = () => new Promise((resolve) => (release = () => resolve(firstPage([row(601)]))));
    const slow = await follow('u2', { url: '@slow' });
    const close = events.subscribe('u1', shorts, () => {});
    assert.deepStrictEqual(await tickAfter(61 * MINUTE), [partOf('UUSH')]);
    close();
    answers.VLUULFslow567890123456789012 = firstPage([row(601)]);
    release();
    await settled(slow.id);
    assert.strictEqual(service.source('u2', slow.id).totals.videos, 1);
    service.deleteSource('u2', slow.id);
  });

  await test('a long read stops when the budget runs low and goes on later from the same place', async () => {
    answers.VLPLlong000001 = firstPage([row(701), more('L2')], { total: 2 });
    answers.L2 = nextPage([row(702)]);
    fetcher.hasRoomForLongRead = () => false;
    const { id } = await follow('u1', { url: 'https://www.youtube.com/playlist?list=PLlong000001' });
    assert.strictEqual((await settled(id)).state, 'paused');
    assert.strictEqual(service.source('u1', id).totals.videos, 1);
    fetcher.hasRoomForLongRead = () => true;
    assert.deepStrictEqual((await tickAfter(2 * MINUTE)).filter((key) => /L2|long/.test(key)), ['L2']);
    assert.deepStrictEqual([videosOf(id).length, service.source('u1', id).totals.fresh], [2, 0]);
  });

  await test('following everything watches the small feed of the newest uploads', async () => {
    const atom = `https://www.youtube.com/feeds/videos.xml?channel_id=${UC}`;
    answers[partOf('UU')] = firstPage([row(202), row(103)]);
    answers[atom] = atomFeed([202, 103]);
    const { id } = await follow('u1', { url: channelUrl, scope: 'all' });
    await settled(id);
    only(id);
    assert.deepStrictEqual(await tickAfter(120 * MINUTE), [atom]);
    answers[atom] = atomFeed([203, 202, 103]);
    answers[partOf('UU')] = firstPage([row(203), row(202), row(103)]);
    assert.deepStrictEqual(await tickAfter(61 * MINUTE), [atom, partOf('UU')]);
    assert.strictEqual(videosOf(id)[0].isFresh, true);
  });

  /* ---------- Opening in the studio ---------- */

  const history = new HistoryRepository(sqlite);
  let captions = null;
  let reads = 0;
  const transcripts = {
    getGuardStatus: () => ({ liveFetchEnabled: false }),
    getCachedTranscript: () => null,
    extract: async () => {
      reads += 1;
      if (typeof captions === 'string') throw new HttpException({ code: captions, message: captions }, 503);
      return captions;
    },
  };
  const shared = { findByKey: () => null, upsert: () => ({ id: 's' }), linkLessonToSource: () => undefined };
  const studio = new MediaHubService(history, transcripts, {}, {}, {}, {}, shared, {}, { isConfigured: () => true });
  const openLesson = (n, { force = false, ...options } = {}) =>
    studio.process(`https://www.youtube.com/watch?v=${vid(n)}`, force, { userId: 'u1' }, 'short', options);

  await test('without captions a video still opens when asked to, and only then', async () => {
    for (const [index, code] of ['no_captions', 'rate_limited', 'timeout', 'live_fetch_disabled'].entries()) {
      captions = code;
      assert.strictEqual(await errorCode(() => openLesson(800 + index)), code, 'the default still reports the problem');
      const lesson = await openLesson(800 + index, { allowInstantOpen: true });
      assert.deepStrictEqual([Boolean(lesson.id), lesson.sentences.length, lesson.media.mediaKind], [true, 0, 'youtube']);
    }
    captions = 'video_unavailable';
    assert.strictEqual(await errorCode(() => openLesson(804, { allowInstantOpen: true })), 'video_unavailable');
  });

  await test('a lesson without a transcript asks again on the next open, but not when the video has no captions', async () => {
    captions = 'rate_limited';
    const before = reads;
    const waiting = await openLesson(801);
    assert.strictEqual(reads, before + 1);
    assert.strictEqual(waiting.transcriptStatus, 'rate_limited');
    await openLesson(800);
    assert.strictEqual(reads, before + 1, 'no_captions is final');

    const words = ['Hello', 'there', 'my', 'friend.'].map((word, i) => ({ word, clean: word, start_sec: i, end_sec: i + 0.8, cue_index: 0 }));
    captions = {
      title: 'Real title', creator: 'Teacher', duration_seconds: 5, timed_words: words, full_raw_transcript: 'Hello there my friend.',
      cues: [{ start: '0:00', end: '0:04', start_sec: 0, end_sec: 4, text: 'Hello there my friend.' }],
    };
    const ready = await openLesson(801);
    assert.deepStrictEqual([ready.id, ready.title, ready.sentences.length], [waiting.id, 'Real title', 1]);

    captions = 'rate_limited';
    assert.strictEqual(await errorCode(() => openLesson(801, { force: true, allowInstantOpen: true })), 'rate_limited');
    assert.strictEqual(history.findById(ready.id, { userId: 'u1' }).sentences.length, 1, 'a real transcript is never replaced by an empty one');
  });

  /* ---------- HTTP ---------- */

  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  const auth = app.get(AuthService);
  const tokenFor = (name) => auth.register({ email: `${name}@example.com`, name, password: `Fixture-${name}-1` }).token;
  const [mine, theirs] = [tokenFor('owner'), tokenFor('stranger')];
  const http = async (token, method, path, body, type = 'application/json') => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': type }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const plusPath = (path) => `/api/content-plus${path}`;
  const imported = await http(mine, 'POST', plusPath('/import'), { title: 'Mine', videos: [{ videoId: vid(1), title: 'One' }, { videoId: vid(2) }] });
  const sourceId = imported.body.source.id;
  const rowId = (await http(mine, 'GET', plusPath(`/${sourceId}`))).body.videos[0].id;
  const routes = [
    ['GET', `/${sourceId}`], ['GET', `/${sourceId}/collections`], ['PATCH', `/${sourceId}`, { title: 'x' }], ['POST', `/${sourceId}/sync`, {}],
    ['POST', `/${sourceId}/reset`, {}], ['POST', `/${sourceId}/videos`, { batchUrlsText: vid(3) }], ['DELETE', `/${sourceId}/videos/${rowId}`],
    ['GET', `/videos/${rowId}/open`], ['PUT', `/videos/${rowId}/done`, { done: true }], ['PATCH', `/videos/${rowId}`, { notes: 'x' }],
    ['GET', `/events?source=${sourceId}`], ['POST', '/import', { sourceId, videos: [{ videoId: vid(1) }] }], ['DELETE', `/${sourceId}`],
  ];

  await test('every route answers 401 without a sign-in', async () => {
    const open = [
      ['GET', '/overview'], ['POST', '/inspect', { url: '@x' }], ['POST', '/follow', { items: [] }],
      ['GET', '/events'], ['GET', '/progress'], ['PUT', '/progress', {}], ['POST', '/progress', {}],
    ];
    for (const [method, path, body] of [...open, ...routes]) {
      const res = await http('', method, plusPath(path), body);
      assert.deepStrictEqual([res.status, JSON.stringify(res.body).includes('auth_required')], [401, true], `${method} ${path}`);
    }
  });

  await test('nobody can read or change what belongs to someone else', async () => {
    for (const [method, path, body] of routes) {
      assert.strictEqual((await http(theirs, method, plusPath(path), body)).status, 404, `${method} ${path}`);
    }
    assert.strictEqual((await http(theirs, 'GET', plusPath('/overview'))).body.overview.sources.length, 0);
    await http(mine, 'PUT', plusPath('/progress'), { videoId: vid(1), position: 50, duration: 100, ranges: [[0, 50]] });
    assert.strictEqual((await http(theirs, 'GET', plusPath(`/progress?videoId=${vid(1)}`))).body.progress, null);
    assert.strictEqual((await http(mine, 'GET', plusPath(`/${sourceId}`))).body.source.totals.videos, 2);
  });

  await test('progress is accepted as JSON and as the plain text a closing page sends', async () => {
    const report = { videoId: vid(1), position: 95, duration: 100, ranges: [[50, 95]] };
    const beacon = await http(mine, 'POST', plusPath('/progress'), report, 'text/plain;charset=UTF-8');
    assert.deepStrictEqual([beacon.status, beacon.body.progress.justCompleted], [200, true]);
    assert.strictEqual((await http(mine, 'POST', plusPath('/progress'), report)).body.progress.done, true);
    const broken = await fetch(`${base}${plusPath('/progress')}`, { method: 'POST', headers: { Authorization: `Bearer ${mine}`, 'Content-Type': 'text/plain' }, body: '{oops' });
    assert.strictEqual(broken.status, 400);
  });

  await test('the live stream delivers events of the signed-in person', async () => {
    const abort = new AbortController();
    const res = await fetch(`${base}${plusPath(`/events?source=${sourceId}`)}`, { headers: { Authorization: `Bearer ${mine}` }, signal: abort.signal });
    assert.match(res.headers.get('content-type'), /text\/event-stream/);
    const reader = res.body.getReader();
    let text = '';
    const until = async (needle) => {
      while (!text.includes(needle)) text += new TextDecoder().decode((await reader.read()).value);
    };
    await until('event: ping');
    assert.strictEqual(events.isOpen(sourceId), true);
    await http(mine, 'PUT', plusPath(`/videos/${rowId}/done`), { done: false });
    await until('event: progress');
    await until('event: source');
    const data = JSON.parse(/event: source\ndata: (.+)\n/.exec(text)[1]);
    assert.deepStrictEqual([data.sourceId, data.totals.done], [sourceId, 0]);
    abort.abort();
    for (let i = 0; i < 100 && events.isOpen(sourceId); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.strictEqual(events.isOpen(sourceId), false, 'closing the page ends the subscription');
  });

  await test('a lesson can only be linked by its owner', async () => {
    const res = await http(mine, 'PATCH', plusPath(`/videos/${rowId}`), { lessonId: 'someone-elses' });
    assert.strictEqual(res.status, 404);
  });

  await plus.close();
  summary();
}

main().catch(() => {});
