#!/usr/bin/env node
/**
 * Flaptap — Channels Unit Test Suite (100% offline, zero network calls)
 * Verifies:
 *  - YouTube Shorts parser (`parseShortsPage`, `extractChannelMetaFromHtml`, `extractInitialDataFromHtml`)
 *  - `ChannelsRepository` against isolated temp SQLite:
 *    newest-first ordering, `sync` ('newer') top insertion, `load-more` ('older') bottom insertion,
 *    strict child-derived video & channel completion, `upNextVideo` jump-including pagination,
 *    and strict user_id isolation
 *  - Completion updates status only and never queues AI extraction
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
  parseYoutubeVideosPage,
  uploadsPlaylistBrowseId,
  playlistBrowseId,
  extractChannelMetaFromHtml,
  extractInitialDataFromHtml,
} = require(path.join(distRoot, 'modules/channels/channels.youtube.service.js'));

const {
  parseRssFeedXml,
  parseYtDlpFlatPlaylistJson,
} = require(path.join(distRoot, 'modules/channels/channels.platform.service.js'));

const {
  isWorkspacePagePath,
  resolveFrontendEntryFile,
} = require(path.join(distRoot, 'core/config/frontend-routes.js'));

const { SqliteService } = require(path.join(distRoot, 'core/database/sqlite.service.js'));
const { ChannelsRepository } = require(path.join(
  distRoot,
  'modules/channels/channels.repository.js',
));
const { ChannelsService } = require(path.join(
  distRoot,
  'modules/channels/channels.service.js',
));
const { ChannelsDiscoveryService } = require(path.join(
  distRoot,
  'modules/channels/channels.discovery.service.js',
));
const {
  isValidReviewSeed,
  locateQuoteInTranscript,
  resolveIdiomSegments,
  findUncoveredSpeechBlocks,
  needsLanguageRepair,
  formatIndexedTranscriptForAi,
  buildShortsTrackerTranslationRules,
} = require(path.join(distRoot, 'modules/channels/channels.review.service.js'));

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

async function testAsync(name, fn) {
  try {
    await fn();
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

test('parseShortsPage ignores feedFilterChipBarRenderer tokens and supports commandExecutorCommand + lockupViewModel', () => {
  const sampleJson = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              selected: true,
              title: 'Shorts',
              content: {
                richGridRenderer: {
                  header: {
                    feedFilterChipBarRenderer: {
                      contents: [
                        {
                          chipCloudChipRenderer: {
                            text: { runs: [{ text: 'Popular' }] },
                            navigationEndpoint: { continuationCommand: { token: 'CHIP_SORT_TOKEN_DO_NOT_USE' } },
                          },
                        },
                      ],
                    },
                  },
                  contents: [
                    {
                      richItemRenderer: {
                        content: {
                          lockupViewModel: {
                            contentId: 'lockup12345',
                            metadata: { lockupMetadataViewModel: { title: { content: 'Break a leg' } } },
                          },
                        },
                      },
                    },
                    {
                      continuationItemRenderer: {
                        continuationEndpoint: {
                          commandExecutorCommand: {
                            commands: [{ continuationCommand: { token: 'REAL_PAGE_2_TOKEN' } }],
                          },
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
          {
            tabRenderer: {
              selected: false,
              title: 'Videos',
              content: {
                continuationItemRenderer: {
                  continuationEndpoint: { continuationCommand: { token: 'OTHER_TAB_TOKEN' } },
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
  assert.strictEqual(parsed.shorts[0].videoId, 'lockup12345');
  assert.strictEqual(parsed.shorts[0].title, 'Break a leg');
  assert.strictEqual(parsed.continuation, 'REAL_PAGE_2_TOKEN');
});

test('isValidReviewSeed rejects garbage titles/views and locateQuoteInTranscript spans compilation clips', () => {
  assert.strictEqual(isValidReviewSeed({ text: 'جمل يومية مهمه جداً.' }), false);
  assert.strictEqual(isValidReviewSeed({ text: '2K views · YouTube Short' }), false);
  assert.strictEqual(isValidReviewSeed({ text: '#Learn_English' }), false);
  assert.strictEqual(isValidReviewSeed({ text: "Don't be modest." }), true);

  const cues = [
    { start_sec: 0.08, end_sec: 4.4, text: '>> Zip it. Zip it.' },
    { start_sec: 4.4, end_sec: 5.92, text: ">> Don't be modest." },
    { start_sec: 5.92, end_sec: 9.2, text: ">> Don't be modest." },
    { start_sec: 9.2, end_sec: 12.559, text: ">> Don't be so modest." },
    { start_sec: 12.559, end_sec: 21.52, text: '>> Are you insane?' },
  ];
  const loc = locateQuoteInTranscript("Don't be modest.", [], cues);
  assert.strictEqual(loc.startSec, 4.4);
  assert.strictEqual(loc.endSec, 12.559);
});

test('resolveIdiomSegments grounds fXeuYgfd624 exact 3 idioms with non-overlapping ms bounds and drops hallucinated Zip it', () => {
  const transcript = {
    duration_seconds: 25,
    cues: [
      { start_sec: 0, end_sec: 1.2, text: 'Keep your chin up.' },
      { start_sec: 1.2, end_sec: 2.099, text: '>> Keep your chin up.' },
      { start_sec: 2.099, end_sec: 3.9, text: '>> Come on, keep your chin up.' },
      { start_sec: 3.9, end_sec: 5.3, text: '>> Keep your chin up.' },
      { start_sec: 5.3, end_sec: 6.4, text: '>> Just keep your chin up.' },
      { start_sec: 6.4, end_sec: 7.4, text: '>> Keep your chin up.' },
      { start_sec: 7.4, end_sec: 8.199, text: '>> Bite the bullet and' },
      { start_sec: 8.199, end_sec: 9.3, text: '>> Bite the bullet.' },
      { start_sec: 9.3, end_sec: 10.399, text: '>> Have to bite the bullet.' },
      { start_sec: 10.399, end_sec: 11.899, text: '>> Bite the bullet on this thing.' },
      { start_sec: 11.899, end_sec: 13.399, text: '>> Bite the bullet. Go on the dick.' },
      { start_sec: 13.399, end_sec: 14.199, text: '>> Just bite the bullet.' },
      { start_sec: 14.199, end_sec: 16.7, text: '>> I go the extra mile.' },
      { start_sec: 16.7, end_sec: 18.7, text: '>> the extra mile.' },
      { start_sec: 18.7, end_sec: 19.799, text: '>> going the extra mile for' },
      { start_sec: 19.799, end_sec: 21.399, text: '>> Really going the extra mile.' },
      { start_sec: 21.399, end_sec: 22.5, text: '>> To go the extra mile.' },
      { start_sec: 22.5, end_sec: 25.899, text: '>> Go on the extra mile.' },
    ],
    timed_words: [
      { word: 'Keep', start_sec: 0, end_sec: 0.2, cue_index: 0 },
      { word: 'chin', start_sec: 0.3, end_sec: 0.6, cue_index: 0 },
      { word: 'up.', start_sec: 0.6, end_sec: 1.2, cue_index: 0 },
      { word: '>>', start_sec: 6.4, end_sec: 6.5, cue_index: 5 },
      { word: 'up.', start_sec: 7.0, end_sec: 7.4, cue_index: 5 },
      { word: '>>', start_sec: 7.4, end_sec: 7.45, cue_index: 6 },
      { word: 'Bite', start_sec: 7.45, end_sec: 7.5, cue_index: 6 },
      { word: 'bullet', start_sec: 7.599, end_sec: 8.0, cue_index: 6 },
      { word: 'bullet.', start_sec: 13.6, end_sec: 14.199, cue_index: 11 },
      { word: '>>', start_sec: 14.199, end_sec: 14.28, cue_index: 12 },
      { word: 'I', start_sec: 14.28, end_sec: 14.4, cue_index: 12 },
      { word: 'go', start_sec: 14.4, end_sec: 14.6, cue_index: 12 },
      { word: 'mile.', start_sec: 24.5, end_sec: 25.0, cue_index: 17 },
    ],
  };

  const raw = [
    { kind: 'idiom', text: 'Keep your chin up', translation: 'خليك متفائل', examples: [{ en: 'Keep your chin up!', tr: 'خليك متفائل!' }] },
    { kind: 'idiom', text: 'Bite the bullet', translation: 'استحمل الصعب', examples: [{ en: 'We have to bite the bullet.', tr: 'لازم نستحمل.' }] },
    { kind: 'idiom', text: 'Go the extra mile', translation: 'ابذل مجهود إضافي', examples: [{ en: 'She always goes the extra mile.', tr: 'هي دايمًا بتبذل مجهود زيادة.' }] },
    { kind: 'idiom', text: 'Zip it', translation: 'اسكت', examples: [{ en: 'Zip it now.', tr: 'اسكت دلوقتي.' }] },
  ];

  const { items } = resolveIdiomSegments(raw, transcript, { durationSeconds: 25 });
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(
    items.map((i) => i.text),
    ['Keep your chin up', 'Bite the bullet', 'Go the extra mile'],
  );
  assert.strictEqual(items[0].startSec, 0);
  assert.strictEqual(items[0].endSec, 7.4);
  assert.strictEqual(items[1].startSec, 7.45);
  assert.ok(Math.round((items[2].startSec - items[1].endSec) * 1000) >= 50);
  assert.ok(items[2].startSec >= 14.28);
  assert.strictEqual(items[2].endSec, 25);
});

test('resolveIdiomSegments bridges ASR noise in jGq4NodsJ-4 and rejects all hallucinated idioms', () => {
  const transcript = {
    duration_seconds: 22,
    cues: [
      { start_sec: 0.3, end_sec: 1.7, text: 'Your fly is open.' },
      { start_sec: 1.7, end_sec: 3.7, text: '>> Your fly is open.' },
      { start_sec: 3.7, end_sec: 5.4, text: '>> Your fly Geller.' },
      { start_sec: 5.4, end_sec: 8.1, text: '>> Your fly is open, Jack.' },
      { start_sec: 8.1, end_sec: 8.8, text: ">> I'm starving." },
      { start_sec: 8.8, end_sec: 9.199, text: ">> She's" },
      { start_sec: 9.199, end_sec: 14.199, text: ">> Good, I'm starving." },
      { start_sec: 14.199, end_sec: 16.799, text: '>> Behind the scenes.' },
      { start_sec: 16.799, end_sec: 22.399, text: '>> Behind the scenes.' },
    ],
    timed_words: [
      { word: 'Your', start_sec: 0.3, end_sec: 0.5, cue_index: 0 },
      { word: 'Jack.', start_sec: 7.5, end_sec: 8.0, cue_index: 3 },
      { word: '>>', start_sec: 8.1, end_sec: 8.18, cue_index: 4 },
      { word: "I'm", start_sec: 8.18, end_sec: 8.35, cue_index: 4 },
      { word: 'starving.', start_sec: 13.5, end_sec: 14.1, cue_index: 6 },
      { word: '>>', start_sec: 14.199, end_sec: 14.28, cue_index: 7 },
      { word: 'Behind', start_sec: 14.28, end_sec: 14.6, cue_index: 7 },
      { word: 'scenes.', start_sec: 21.5, end_sec: 22.0, cue_index: 8 },
    ],
  };

  const raw = [
    { kind: 'expression', text: 'Your fly is open' },
    { kind: 'expression', text: "I'm starving" },
    { kind: 'idiom', text: 'Behind the scenes' },
    { kind: 'idiom', text: "Don't be modest." },
    { kind: 'idiom', text: "You're on fire." },
    { kind: 'idiom', text: 'Zip it.' },
    { kind: 'idiom', text: 'Zip it up.' },
  ];

  const { items } = resolveIdiomSegments(raw, transcript, { durationSeconds: 22 });
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(
    items.map((i) => i.text),
    ['Your fly is open', "I'm starving", 'Behind the scenes'],
  );
  assert.strictEqual(items[0].startSec, 0.3);
  assert.strictEqual(items[1].startSec, 8.18);
  assert.ok(items[1].endSec >= 14.1);
  assert.strictEqual(items[2].startSec, 14.28);
});

test('resolveIdiomSegments spans full Zip it compilation in eGj4alVvA3g without 1.199 truncation', () => {
  const transcript = {
    duration_seconds: 21,
    cues: [
      { start_sec: 0.08, end_sec: 1.199, text: 'You zip it. All right.' },
      { start_sec: 1.199, end_sec: 2.08, text: '>> Zip it. But' },
      { start_sec: 2.08, end_sec: 2.879, text: '>> zip it or' },
      { start_sec: 2.879, end_sec: 4.4, text: '>> zip it. Zip it.' },
      { start_sec: 4.4, end_sec: 5.92, text: ">> Don't be modest." },
      { start_sec: 5.92, end_sec: 12.559, text: ">> Don't be so modest." },
      { start_sec: 12.559, end_sec: 21.52, text: '>> Are you insane?' },
    ],
    timed_words: [
      { word: 'You', start_sec: 0.08, end_sec: 0.24, cue_index: 0 },
      { word: 'zip', start_sec: 0.24, end_sec: 0.48, cue_index: 0 },
      { word: 'it.', start_sec: 3.76, end_sec: 4.4, cue_index: 3 },
      { word: '>>', start_sec: 4.4, end_sec: 4.52, cue_index: 4 },
      { word: "Don't", start_sec: 4.52, end_sec: 4.64, cue_index: 4 },
      { word: 'modest.', start_sec: 11.36, end_sec: 12.559, cue_index: 5 },
      { word: '>>', start_sec: 12.559, end_sec: 12.68, cue_index: 6 },
      { word: 'Are', start_sec: 12.68, end_sec: 12.8, cue_index: 6 },
      { word: 'insane?', start_sec: 18.8, end_sec: 21.52, cue_index: 6 },
    ],
  };

  const { items } = resolveIdiomSegments(
    [
      { kind: 'idiom', text: 'Zip it', contextSentence: 'You zip it. All right.' },
      { kind: 'expression', text: "Don't be modest", contextSentence: "Don't be modest." },
      { kind: 'expression', text: 'Are you insane?', contextSentence: 'Are you insane?' },
    ],
    transcript,
    { durationSeconds: 21 },
  );

  assert.strictEqual(items.length, 3);
  assert.strictEqual(items[0].startSec, 0.08);
  assert.ok(items[0].endSec >= 4.4 && items[0].endSec <= 4.47);
  assert.strictEqual(items[1].startSec, 4.52);
  assert.ok(items[1].endSec >= 12.559 && items[1].endSec <= 12.63);
  assert.strictEqual(items[2].startSec, 12.68);
});

test('resolveIdiomSegments handles long videos (>14s segments), variant deduplication, and formatIndexedTranscriptForAi', () => {
  const transcript = {
    duration_seconds: 75,
    cues: [
      { start_sec: 0.5, end_sec: 12.0, text: 'First let us talk about going the extra mile at work.' },
      { start_sec: 12.0, end_sec: 26.5, text: 'When you go the extra mile, your team notices immediately.' },
      { start_sec: 27.0, end_sec: 48.0, text: 'Next up is bite the bullet when making tough calls.' },
    ],
    timed_words: [
      { word: 'First', start_sec: 0.5, end_sec: 0.8, cue_index: 0 },
      { word: 'immediately.', start_sec: 25.8, end_sec: 26.5, cue_index: 1 },
      { word: 'Next', start_sec: 27.0, end_sec: 27.3, cue_index: 2 },
      { word: 'calls.', start_sec: 47.2, end_sec: 48.0, cue_index: 2 },
    ],
  };

  const indexed = formatIndexedTranscriptForAi(transcript);
  assert.ok(indexed.includes('#0 [0.500-12.000]'));
  assert.ok(indexed.includes('#2 [27.000-48.000]'));

  const { items } = resolveIdiomSegments(
    [
      { kind: 'idiom', text: 'Go the extra mile' },
      { kind: 'idiom', text: 'Going the extra mile' },
      { kind: 'idiom', text: 'Bite the bullet' },
    ],
    transcript,
    { durationSeconds: 75 },
  );

  assert.strictEqual(items.length, 2);
  assert.strictEqual(items[0].startSec, 0.5);
  assert.ok(items[0].endSec >= 26.5); // No 14s cap!
  assert.ok(Math.round((items[1].startSec - items[0].endSec) * 1000) >= 50);
});

test('needsLanguageRepair detects English leaks for ar-eg and passes valid translations', () => {
  assert.strictEqual(
    needsLanguageRepair(
      [{ kind: 'idiom', text: 'Your fly is open.', translation: 'Your fly is open.', meaning: 'Zippers open', examples: [{ en: 'Your fly is open.', tr: 'سوستة البنطلون مفتوحة' }] }],
      'ar-eg',
    ),
    true,
  );
  assert.strictEqual(
    needsLanguageRepair(
      [{
        kind: 'idiom',
        text: 'Bite the bullet',
        translation: 'تستحمل الصعب',
        meaning: 'تواجه موقف صعب بشجاعة.',
        focusTip: 'انطق حرف الـ T في bullet مخفف.',
        examples: [{ en: 'I had to bite the bullet.', tr: 'اضطريت أستحمل الموقف.' }],
      }],
      'ar-eg',
    ),
    false,
  );
  assert.strictEqual(
    needsLanguageRepair(
      [{ kind: 'idiom', text: 'Bite the bullet', translation: '', meaning: 'Face a hard situation bravely.', examples: [{ en: 'Bite the bullet.', tr: '' }] }],
      'en-us',
    ),
    false,
  );
});

test('Shorts Tracker translation contract enforces living equivalents, never literal calques, slash-separated', () => {
  const egRules = buildShortsTrackerTranslationRules({
    code: 'ar',
    tag: 'ar-eg',
    displayLabel: 'Arabic (Egyptian)',
    promptStyle: 'Natural Egyptian Arabic',
  }).join('\n');

  assert.ok(egRules.includes('NEVER the individual words'));
  assert.ok(egRules.includes('ZERO LITERAL CALQUES'));
  assert.ok(egRules.includes('" / "'));
  assert.ok(egRules.includes('CALIBRATION (Egyptian Arabic)'));
  assert.ok(egRules.includes('انقلب السحر على الساحر'));
  assert.ok(egRules.includes('بالتوفيق / ربنا يوفقك'));

  const msaRules = buildShortsTrackerTranslationRules({
    code: 'ar',
    tag: 'ar-msa',
    displayLabel: 'Arabic (Modern Standard)',
    promptStyle: 'Clear modern standard Arabic',
  }).join('\n');

  assert.ok(msaRules.includes('ZERO LITERAL CALQUES'));
  assert.ok(msaRules.includes('" / "'));
  assert.ok(msaRules.includes('CALIBRATION (Arabic)'));
  assert.ok(msaRules.includes('انقلب السحر على الساحر'));
  assert.ok(msaRules.includes('في غاية السهولة / سهل جدًا'));
});

test('findUncoveredSpeechBlocks & resolveIdiomSegments recover ASR-garbled brchiRagDi0 opening (Nighty night -> 99.)', () => {
  const transcript = {
    duration_seconds: 22,
    cues: [
      { start_sec: 0.1, end_sec: 1.799, text: '99.' },
      { start_sec: 1.799, end_sec: 3.799, text: '>> 99.' },
      { start_sec: 3.799, end_sec: 5.699, text: '>> 99.' },
      { start_sec: 5.699, end_sec: 7.5, text: '>> 99.' },
      { start_sec: 7.5, end_sec: 8.8, text: '>> 99.' },
      { start_sec: 8.8, end_sec: 10.399, text: '>> Have a nice day.' },
      { start_sec: 10.399, end_sec: 11.6, text: '>> Have a nice day.' },
      { start_sec: 11.6, end_sec: 12.699, text: '>> Have a nice day.' },
      { start_sec: 12.699, end_sec: 14.1, text: '>> Have a nice day.' },
      { start_sec: 14.1, end_sec: 14.899, text: '>> Have a nice day.' },
      { start_sec: 14.899, end_sec: 16.399, text: '>> Less is more.' },
      { start_sec: 16.399, end_sec: 17.799, text: '>> Less is more.' },
      { start_sec: 17.799, end_sec: 18.899, text: '>> Less is more.' },
      { start_sec: 18.899, end_sec: 19.6, text: '>> Less is more.' },
      { start_sec: 19.6, end_sec: 22.399, text: '>> Less is more.' },
    ],
    timed_words: [
      { word: '99.', start_sec: 0.1, end_sec: 1.799, cue_index: 0 },
      { word: '99.', start_sec: 8.15, end_sec: 8.8, cue_index: 4 },
      { word: '>>', start_sec: 8.8, end_sec: 8.9, cue_index: 5 },
      { word: 'Have', start_sec: 8.9, end_sec: 9.0, cue_index: 5 },
      { word: 'day.', start_sec: 14.3, end_sec: 14.899, cue_index: 9 },
      { word: '>>', start_sec: 14.899, end_sec: 14.999, cue_index: 10 },
      { word: 'Less', start_sec: 14.999, end_sec: 15.1, cue_index: 10 },
      { word: 'more.', start_sec: 20.1, end_sec: 22.399, cue_index: 14 },
    ],
  };

  // 1) Missing opening block detected when only 2 items extracted
  const partial = resolveIdiomSegments(
    [
      { kind: 'expression', text: 'Have a nice day', cueStart: 5, cueEnd: 9 },
      { kind: 'idiom', text: 'Less is more', cueStart: 10, cueEnd: 14 },
    ],
    transcript,
    { durationSeconds: 22 },
  );
  assert.strictEqual(partial.items.length, 2);
  const gaps = findUncoveredSpeechBlocks(transcript.cues, partial.items);
  assert.strictEqual(gaps.length, 1);
  assert.strictEqual(gaps[0].startCue, 0);
  assert.strictEqual(gaps[0].endCue, 4);

  // 2) Pass 2 recovery with usedYoutubeVideo: false + cueStart/cueEnd on ASR-garbled block
  const fullTextMode = resolveIdiomSegments(
    [
      { kind: 'expression', text: 'Nighty night', cueStart: 0, cueEnd: 4, anchors: ['Nighty night.'] },
      { kind: 'expression', text: 'Have a nice day', cueStart: 5, cueEnd: 9 },
      { kind: 'idiom', text: 'Less is more', cueStart: 10, cueEnd: 14 },
      { kind: 'idiom', text: 'Zip it', cueStart: 0, cueEnd: 4 },
    ],
    transcript,
    { durationSeconds: 22, usedYoutubeVideo: false },
  );
  assert.strictEqual(fullTextMode.items.length, 3);
  assert.deepStrictEqual(
    fullTextMode.items.map((i) => i.text),
    ['Nighty night', 'Have a nice day', 'Less is more'],
  );
  assert.strictEqual(fullTextMode.items[0].startSec, 0.1);
  assert.ok(fullTextMode.items[0].endSec <= 8.85);
  assert.strictEqual(fullTextMode.items[1].startSec, 8.9);
  assert.ok(fullTextMode.items[1].endSec <= 14.949);
  assert.strictEqual(fullTextMode.items[2].startSec, 14.999);
  assert.strictEqual(findUncoveredSpeechBlocks(transcript.cues, fullTextMode.items).length, 0);

  // 3) Pass 2 recovery with usedYoutubeVideo: true + timestamps only
  const fullVideoMode = resolveIdiomSegments(
    [
      { kind: 'expression', text: 'Nighty night', startSec: 0.1, endSec: 8.7, anchors: ['Nighty night.'] },
      { kind: 'expression', text: 'Have a nice day' },
      { kind: 'idiom', text: 'Less is more' },
      { kind: 'idiom', text: 'Hallucinated phrase', startSec: 1.0, endSec: 5.0 },
    ],
    transcript,
    { durationSeconds: 22, usedYoutubeVideo: true },
  );
  assert.strictEqual(fullVideoMode.items.length, 3);
  assert.deepStrictEqual(
    fullVideoMode.items.map((i) => i.text),
    ['Nighty night', 'Have a nice day', 'Less is more'],
  );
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

test('frontend-routes resolves /radar, /radar/bank, /radar/:id, /channels, /channels/:id, and /feeds to index.html', () => {
  assert.strictEqual(isWorkspacePagePath('/radar'), true);
  assert.strictEqual(isWorkspacePagePath('/radar/bank'), true);
  assert.strictEqual(isWorkspacePagePath('/radar/ch_123'), true);
  assert.strictEqual(resolveFrontendEntryFile('/radar/bank'), 'index.html');
  assert.strictEqual(isWorkspacePagePath('/channels'), true);
  assert.strictEqual(isWorkspacePagePath('/channels/ch_123'), true);
  assert.strictEqual(isWorkspacePagePath('/feeds'), true);
  assert.strictEqual(resolveFrontendEntryFile('/channels/ch_123'), 'index.html');
});

test('Multi-platform discovery & offline RSS/YouTube/yt-dlp parsers work cleanly without network', () => {
  const d = new ChannelsDiscoveryService(null, null);

  const ytPl = d.parseChannelIdentity({ sourceUrl: 'https://www.youtube.com/playlist?list=PLabc12345' });
  assert.strictEqual(ytPl.platform, 'YouTube Playlist');
  assert.strictEqual(ytPl.contentScope, 'playlist');
  assert.strictEqual(playlistBrowseId('PLabc12345'), 'VLPLabc12345');
  assert.strictEqual(uploadsPlaylistBrowseId('UC1234567890123456789012'), 'VLUU1234567890123456789012');

  const ytVid = d.parseChannelIdentity({ sourceUrl: 'https://www.youtube.com/@mkbhd/videos' });
  assert.strictEqual(ytVid.platform, 'YouTube');
  assert.strictEqual(ytVid.contentScope, 'videos');

  const tt = d.parseChannelIdentity({ sourceUrl: 'https://www.tiktok.com/@englishwithlucy' });
  assert.strictEqual(tt.platform, 'TikTok');
  assert.strictEqual(tt.handle, '@englishwithlucy');

  const ig = d.parseChannelIdentity({ sourceUrl: 'https://www.instagram.com/bbclearningenglish/' });
  assert.strictEqual(ig.platform, 'Instagram');

  const x = d.parseChannelIdentity({ sourceUrl: 'https://x.com/merriamwebster' });
  assert.strictEqual(x.platform, 'X');

  const rss = d.parseChannelIdentity({ sourceUrl: 'https://feeds.simplecast.com/54nAGcIl' });
  assert.strictEqual(rss.platform, 'Podcast RSS');
  assert.strictEqual(rss.contentScope, 'feed');

  const ytPage = parseYoutubeVideosPage({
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
                          videoRenderer: {
                            videoId: 'dQw4w9WgXcQ',
                            title: { runs: [{ text: 'Long form video test' }] },
                            lengthText: { simpleText: '12:34' },
                            publishedTimeText: { simpleText: '2 days ago' },
                          },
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
  });
  assert.strictEqual(ytPage.shorts.length, 1);
  assert.strictEqual(ytPage.shorts[0].videoId, 'dQw4w9WgXcQ');
  assert.strictEqual(ytPage.shorts[0].isShort, false);

  const rssParsed = parseRssFeedXml(
    `<?xml version="1.0"?><rss><channel><title>Tech Daily</title><description>Show</description><item><title>Ep 1</title><enclosure url="https://cdn.example.com/ep1.mp3" type="audio/mpeg"/><itunes:duration>15:30</itunes:duration></item></channel></rss>`,
    'https://cdn.example.com/feed.xml',
  );
  assert.strictEqual(rssParsed.title, 'Tech Daily');
  assert.strictEqual(rssParsed.entries.length, 1);
  assert.strictEqual(rssParsed.entries[0].durationSeconds, 930);

  const ytdlpParsed = parseYtDlpFlatPlaylistJson(
    JSON.stringify({
      title: 'TikTok Creator',
      uploader: 'Creator',
      entries: [
        { id: '999', webpage_url: 'https://www.tiktok.com/@creator/video/999', title: 'Clip one', duration: 42 },
      ],
    }),
    'TikTok',
  );
  assert.strictEqual(ytdlpParsed.entries.length, 1);
  assert.strictEqual(ytdlpParsed.entries[0].isShort, true);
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

  test('Strict derived completion + auto UpNext pagination across >200 videos + user_id isolation + SRS mastery', () => {
    // Add 165 more older videos (total 170) so #51 lands on page 2 cleanly
    const batch = [];
    for (let i = 10; i < 175; i++) {
      batch.push({
        sourceUrl: `https://www.youtube.com/shorts/oldvid${String(i).padStart(5, '0')}`,
        title: `Older ${i}`,
      });
    }
    repo.insertVideosIntoChannel('u1', createdChannelId, discovery.parseVideosInput({ videos: batch }), 'older');

    const full = repo.getChannelDetail('u1', createdChannelId, { limit: 96 });
    assert.strictEqual(full.stats.totalVideos, 170);

    // Complete first 50 videos
    for (let i = 0; i < 50; i++) {
      const vid = full.videos[i];
      repo.updateVideoItems('u1', createdChannelId, vid.id, (items) =>
        items.map((it) => ({ ...it, completed: true })),
      );
    }

    // Default getChannelDetail (limit=36, no page) must land on page 2 containing Up Next (#51)!
    const opened = repo.getChannelDetail('u1', createdChannelId, { limit: 36 });
    assert.strictEqual(opened.stats.completedVideos, 50);
    assert.strictEqual(opened.upNextVideo.queueOrderNumber, 51);
    assert.strictEqual(opened.pagination.page, 2);
    assert.ok(opened.videos.some((v) => v.id === opened.upNextVideo.id));

    // Save 2 review items on video #1 and verify listReview returns videoOrderNumber=1 for BOTH (no #2 bug)
    const firstVideoId = full.videos[0].id;
    repo.replaceVideoReviewItems('u1', createdChannelId, firstVideoId, [
      {
        kind: 'idiom',
        text: 'Zip it.',
        ipa: '/ˈzɪp ɪt/',
        translation: 'اصمت / اخرس',
        meaning: 'Tell someone to stop talking immediately.',
        register: 'casual',
        examples: [{ en: 'Zip it before the boss hears you.', tr: 'اسكت قبل ما المدير يسمعك.' }],
      },
      {
        kind: 'expression',
        text: "Don't be modest.",
        ipa: '/doʊnt bi ˈmɑːdəst/',
        translation: 'لا تقلل من شأن نفسك',
        meaning: 'Accept praise without downplaying your achievement.',
        register: 'everyday',
        examples: [{ en: "You did amazing work — don't be modest!", tr: 'أنت عملت شغل رائع — بلاش تواضع زيادة!' }],
      },
    ]);

    const lib = repo.listReview('u1', {});
    assert.strictEqual(lib.items.length, 2);
    assert.strictEqual(lib.items[0].videoOrderNumber, 1);
    assert.strictEqual(lib.items[1].videoOrderNumber, 1);
    assert.ok(lib.items.some((i) => i.examples.length === 1 && i.examples[0].en.includes('Zip it')));

    const rated = repo.rateReviewItem('u1', lib.items[0].id, 'easy');
    assert.strictEqual(rated.masteryLevel, 3);
    assert.strictEqual(rated.reviewCount, 2);
    assert.strictEqual(repo.getReviewSummary('u1').masteredCount, 1);

    // User 2 cannot read User 1's channel or rate User 1's review item
    assert.strictEqual(repo.getChannelDetail('u2', createdChannelId), null);
    assert.strictEqual(repo.listChannels('u2').length, 0);
    assert.strictEqual(repo.rateReviewItem('u2', lib.items[0].id, 'again'), null);

    // Verify getVideoReviewItems returns items ordered chronologically by start_sec ASC regardless of kind
    repo.replaceVideoReviewItems('u1', createdChannelId, firstVideoId, [
      { kind: 'idiom', text: 'Later idiom', startSec: 12.5, endSec: 20.1 },
      { kind: 'expression', text: 'Earlier expression', startSec: 0.2, endSec: 5.4 },
    ]);
    const videoRev = repo.getVideoReviewItems('u1', createdChannelId, firstVideoId);
    assert.deepStrictEqual(
      videoRev.items.map((i) => i.text),
      ['Earlier expression', 'Later idiom'],
    );
  });

  test('Completing a Short updates status only and never queues AI extraction', () => {
    const detail = repo.getChannelDetail('u1', createdChannelId, { limit: 96 });
    const target = detail.videos.find((v) => v.status !== 'done');
    assert.ok(target, 'Expected an incomplete Short for this regression check.');

    let queueCalls = 0;
    const reviewStub = {
      queueVideoReview() {
        queueCalls += 1;
        return true;
      },
    };
    const service = new ChannelsService(repo, discovery, {}, sqlite, {}, reviewStub);
    const res = service.toggleItem('u1', createdChannelId, target.id, { checkAll: true });

    assert.strictEqual(res.transitionedToDone, true);
    assert.strictEqual(res.reviewQueued, false);
    assert.strictEqual(queueCalls, 0);
    assert.strictEqual(res.video.status, 'done');
  });

  test('Creator Radar Study Bank: default 1x, non-done visibility, unlimited logReview/undo, least-reviewed sort, bulk & quick-add', () => {
    const detail = repo.getChannelDetail('u1', createdChannelId, { limit: 96 });
    const pendingVid = detail.videos.find((v) => v.status !== 'done');
    assert.ok(pendingVid, 'Expected an in-progress/pending video');

    // Replace items on a NON-DONE video: items must STILL appear in Study Bank starting at reviewCount = 1!
    repo.replaceVideoReviewItems('u1', createdChannelId, pendingVid.id, [
      {
        kind: 'idiom',
        text: 'Break the ice',
        ipa: '/breɪk ði aɪs/',
        translation: 'اكسر الجليد',
        meaning: 'Make people feel relaxed at the start.',
        register: 'everyday',
        examples: [{ en: 'A quick joke helps break the ice.', tr: 'نكتة سريعة بتكسر الجليد.' }],
      },
      {
        kind: 'vocab',
        text: 'Swamped',
        translation: 'مضغوط جداً',
        meaning: 'Overwhelmed with work.',
        examples: [],
      },
    ]);

    const bankAll = repo.listReview('u1', { sort: 'least_reviewed' });
    const breakIce = bankAll.items.find((i) => i.text === 'Break the ice');
    const swamped = bankAll.items.find((i) => i.text === 'Swamped');
    assert.ok(breakIce && swamped, 'Items from non-done videos must appear in Study Bank immediately');
    assert.strictEqual(breakIce.reviewCount, 1);
    assert.strictEqual(swamped.reviewCount, 1);

    // Log review increments counter cleanly (1 -> 2 -> 3)
    const logged1 = repo.logReviewItem('u1', swamped.id, { delta: 1 });
    assert.strictEqual(logged1.item.reviewCount, 2);
    const logged2 = repo.logReviewItem('u1', swamped.id, { delta: 1 });
    assert.strictEqual(logged2.item.reviewCount, 3);

    // Undo decrements by 1 (3 -> 2)
    const undone = repo.undoReviewItem('u1', swamped.id);
    assert.strictEqual(undone.item.reviewCount, 2);

    // Least-reviewed-first puts 1x items before 2x items
    const sorted = repo.listReview('u1', { sort: 'least_reviewed' });
    assert.strictEqual(sorted.items[0].reviewCount, 1);
    const swampedIdx = sorted.items.findIndex((i) => i.id === swamped.id);
    const breakIceIdx = sorted.items.findIndex((i) => i.id === breakIce.id);
    assert.ok(breakIceIdx < swampedIdx, 'Lower review_count (1x) must appear before higher review_count (2x)');

    // Re-extraction on matching text preserves existing reviewCount + userNote + isFavorite
    const updatedItem = repo.updateReviewItem('u1', swamped.id, {
      userNote: 'Always say I am swamped with work',
      isFavorite: true,
    });
    assert.strictEqual(updatedItem.isFavorite, true);
    assert.strictEqual(updatedItem.userNote, 'Always say I am swamped with work');

    repo.replaceVideoReviewItems('u1', createdChannelId, pendingVid.id, [
      { kind: 'vocab', text: 'Swamped', translation: 'مضغوط جداً', meaning: 'Very busy', examples: [] },
    ]);
    const afterReextract = repo.listReview('u1', { favorite: '1' }).items.find((i) => i.text === 'Swamped');
    assert.ok(afterReextract);
    assert.strictEqual(afterReextract.reviewCount, 2);
    assert.strictEqual(afterReextract.isFavorite, true);

    // Quick Capture + bulk log_review + video notes
    const qc = repo.findOrCreateQuickCaptureVideo('u1');
    const quickAdded = repo.addManualReviewItem('u1', qc.channelId, qc.videoId, {
      kind: 'expression',
      text: 'Cut to the chase',
      translation: 'ادخل في الموضوع',
    });
    assert.strictEqual(quickAdded.reviewCount, 1);

    const bulk = repo.bulkReviewAction('u1', [quickAdded.id], 'log_review');
    assert.strictEqual(bulk.affected, 1);
    const quickAfterBulk = repo.listReview('u1', {}).items.find((i) => i.id === quickAdded.id);
    assert.strictEqual(quickAfterBulk.reviewCount, 2);

    const savedNotes = repo.updateVideoNotes('u1', createdChannelId, pendingVid.id, 'Focus on linked vowels');
    assert.strictEqual(savedNotes.notes, 'Focus on linked vowels');

    // Summary parity check
    const summary = repo.getReviewSummary('u1');
    assert.ok(summary.minReviewCount >= 1);
    assert.ok(summary.totalReviews >= summary.totalItems);
  });

  sqlite.onModuleDestroy();
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

(async () => {
  await testAsync('ChannelsDiscoveryService.extractVideoTargetWordsWithAi enforces Shorts Tracker translation rules and preserves slash-separated output', async () => {
    let captured = null;
    const stubAntigravity = {
      async executeChat(_uid, req) {
        captured = req;
        return {
          content: JSON.stringify({
            words: [
              {
                term: "The joke's on you",
                ipa: '/ðə dʒoʊks ɑːn juː/',
                partOfSpeech: 'idiom',
                translation: 'انقلب السحر على الساحر / الضحكة رجعت عليك',
                definition: 'Said when a trick or scheme backfires on the person who planned it.',
                contextSentence: "You thought you fooled me, but the joke's on you.",
                coachTip: 'Link "joke\'s on" smoothly with a soft /z/ into "on".',
              },
            ],
          }),
        };
      },
    };

    const svc = new ChannelsDiscoveryService(stubAntigravity);
    const words = await svc.extractVideoTargetWordsWithAi({
      userId: 'u1',
      videoTitle: "The joke's on you!",
      videoDescription: 'Quick idiom clip',
      channelTitle: 'Test Channel',
      targetLanguage: 'ar-eg',
      transcriptText: "You thought you fooled me, but the joke's on you.",
    });

    assert.ok(captured && typeof captured.systemPrompt === 'string');
    assert.ok(captured.systemPrompt.includes('ZERO LITERAL CALQUES'));
    assert.ok(captured.systemPrompt.includes('" / "'));
    assert.ok(captured.systemPrompt.includes('انقلب السحر على الساحر'));
    assert.strictEqual(words.length, 1);
    assert.strictEqual(words[0].translation, 'انقلب السحر على الساحر / الضحكة رجعت عليك');
  });

  console.log(`\n🎉 Channels unit tests passed (${passed} tests).\n`);
})().catch((err) => {
  console.error('❌ Async test runner failed:', err);
  process.exit(1);
});
