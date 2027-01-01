# Flaptap — Architectural Constitution & Agentic Directives (`AGENTS.md`)

> **MANDATORY CONSTITUTIONAL LAW FOR FLAPTAP**
>
> Cognitive linguistic work is executed **only** through the **AI engine the user chose** (`AiEnginesModule` behind the `AntigravityService` facade): the agents Antigravity, Claude Code, Codex and OpenCode, or an API link to any provider. Never run local ML/LLM models or static regex wordlists. Application code handles deterministic plumbing: caption extraction, millisecond sentence/paragraph alignment, clean URL routing, SQLite persistence, authentication, and UI rendering.

---

## 1. AI Engines & Control Center

1. **One facade, many engines (`backend/src/modules/ai-engines/`)**
   - Every AI feature calls [`AntigravityService`](file:///Users/abdallah/workspace/flaptap/backend/src/modules/antigravity/antigravity.service.ts) (`executeChat`, `chatJson`). It picks the engine for that person and feature, tries their backups in order, and logs each attempt. Features never talk to a program or provider themselves and never name an engine in prompts or errors; use `activeEngine()` and `unavailableMessage()`.
   - **Agents** run as programs on the host with the user's own sign-in (`ai-engines.agents.service.ts`). **Links** are plain HTTPS in four wire formats: OpenAI Chat, OpenAI Responses, Anthropic Messages, Gemini (`ai-engines.http.service.ts`). An agent can also run on a link. Claude Code, Codex and OpenCode never load the user's personal rules, plugins or memory (`AGENTS.md`, `CLAUDE.md`), which would leak into answers.
   - Antigravity is the default where it is installed; otherwise the first ready link is. Its models, quotas, MCP servers, plugins and schema settings sync live from `agy`; it runs inside `data/antigravity-runtime/`. `FLAPTAP_AI_AGENTS=off` hides every agent, so Flaptap runs on links alone.
   - Models, effort levels and defaults come from live lists and the public model catalog, never from hardcoded lists. Lists are checked every 6 hours, kept in `ai_model_snapshots`, and compared to report new, removed, renamed and changed models. A failed check keeps the last good list.
   - A model or effort the person picked is never replaced. If it was withdrawn or is not offered, the request stops before it is sent and says why (`resolveEffort`, `assertOffered`). Only Antigravity's untouched built-in default may move to a live model.
   - Screens show the provider, the exact model id and the effort in the provider's own words. Results are stored with the model that really answered (`modelUsed`), never the planned one.
   - Large jobs go through `core/ai/request-planner.ts`: one request when it fits, otherwise parts side by side, sized by `workLimits()`. When an error means that no request can succeed (`isHopeless`), the rest is not sent.
2. **Money, keys and safety**
   - Backups are empty until the user adds one. Never send a request to an engine the user did not choose.
   - A streamed answer that already started is never repeated on another engine.
   - Keys are encrypted at rest (`ai-engines.vault.ts`), never returned to the browser or written to logs, and never follow a link to another host. Private and loopback addresses work only from the computer that runs Flaptap.
   - Requests carrying transcripts or other outside text run with `textOnly` (no tools).
3. **Control Center (`/ai-engines`, `/ai-engines/:id`) and the indicator**
   - All engine settings live on this page ([`frontend/ai-engines/`](file:///Users/abdallah/workspace/flaptap/frontend/ai-engines/)). `/ai-engines/antigravity` hosts Antigravity's own panel; the old `/antigravity` address redirects there.
   - Every view with an AI action names the AI that will answer, right beside the action, with `<ai-used for="<group>">` ([`indicator.js`](file:///Users/abdallah/workspace/flaptap/frontend/ai-engines/indicator.js)). The value is a feature group of `ai-engines.settings.ts`, because a group can have an engine of its own. It is a link to `/ai-engines` and never a control: no feature has a model or provider selector.
   - Switching applies from the next request, with no reload. Status and page data must never wait for a program to start.
   - Tests use `scripts/fixtures/mock_ai_provider.js`, never a real account.
4. Connected speech, idioms, contextual vocabulary, prosody coaching, translations, dialogues, and phonetics workouts must remain 100% model-authored via engineered prompts.

---

## 2. Cognitive, Segmentation & Playback Contracts

| Feature | Owner | Contract |
| :--- | :--- | :--- |
| **Dynamic AI Coach & Word Lookup** | `PlayroomAnalysisService` | Verbatim-grounded Connected Speech (IPA + mouth mechanics), Expressions/Idioms, Key Vocabulary, Prosody Brief, and Contextual Word Definitions. |
| **Lenses (Extraction)** | `LensService` (`playroom/lenses/`) | User-editable extraction templates (tech terms, fillers, idioms, any custom idea) over a chosen part of a video. Every finding must match the transcript verbatim and carries its millisecond range. **One stage:** a single streamed request finds the items for all chosen lenses, files each under one lens and explains it (`lens.prompt.ts`); a long transcript is cut into parts that run side by side, and items appear while the answer is still written. Never split this into more requests. An expression belongs to one lens per video (`lens-claims.ts`), so nobody studies it twice. Finished ranges are stored per lens and never requested again. Levels and registers are display filters, never new AI calls. All lens requests run with `textOnly` (no tools). |
| **World-Language Translation** | `PlayroomTranslationService` | Translate spoken English into 170+ languages (`ar` default). Standard register; preserve names and technical terms in Latin script (`<bdi class="tech-loanword" dir="ltr">` for RTL). |
| **Dialogue Generation** | `StreetTalkService` | Author realistic spoken American dialogues with connected speech, expressions, and vocabulary. |
| **Phonetics Workouts** | `PhoneticsService` | Author articulatory workouts with IPA, tongue/jaw mechanics, and spoken drill lines. |
| **Caption Extraction & Timing** | `TranscriptService` + Python helper | JSON3 word-offset ingestion, rolling-cue deduplication, and explicit failure taxonomy. |
| **Sentence & Paragraph Alignment** | `segmentation.ts` | Punctuated transcripts cut strictly at grammatical sentence endings (`.`, `?`, `!`), never mid-sentence. Unpunctuated ASR combines acoustic pause absorption with syntactic completeness. `ChunkItem[]` paragraphs are strictly contiguous unions of complete sentences. |

### Playback Boundary Law

- Prefer YouTube JSON3 per-word `tOffsetMs` values over interpolation; store and compare timings at **millisecond precision** (3 decimals).
- Absorb natural acoustic decay at sentence end (up to `+420ms` into inter-sentence pauses) while staying at least `50ms` before the next sentence onset — zero mid-syllable clipping.
- Preserve verbatim text character-for-character across all `<mark>` highlights (`highlightsAreVerbatim`).

### Caption Failure Contract

- `video_unavailable` (`404`, no retry) · `no_captions` (`422`, no retry) · `rate_limited` (`503`, retry offered with cooldown) · `live_fetch_disabled` (`503`, guard kill-switch active) · `timeout` (`503`, retry offered).

### Transcript Provider Rate-Limit Guard Law

- All live outbound transcript/subtitle fetches MUST flow through [`TranscriptProviderGuard`](file:///Users/abdallah/workspace/flaptap/backend/src/core/media/transcript-provider-guard.service.ts) (`TranscriptService` / `MediaTranscriptionService`); never bypass it or invoke `extract_transcript.py`, `transcribe_media.py`, or `yt-dlp` against live URLs in loops.
- AI agents and automated test suites MUST NOT hit live YouTube or external media providers during development, debugging, or testing; set `FLAPTAP_LIVE_TRANSCRIPTS=off` (default under `NODE_ENV=test`) and use cached lessons, SQLite fixtures, or manual transcript import.
- Never retry immediately after a `rate_limited` (`503`) response; respect `retryAfterSec` / persisted cooldown state so network IP blocks are never extended.

---

## 3. Persistence, Auth Gate & Performance

1. **Native SQLite WAL (`node:sqlite`) & Strict Isolation**
   - `SqliteService` manages `data/flaptap.sqlite` using Node's native `DatabaseSync` (`node:sqlite`).
   - **Zero Benefit Before Sign-In:** Visitors can browse all UI surfaces, but every value-producing action opens the auth gate before execution (saving and auto-resuming the pending action), and every protected route enforces `requireAuthenticatedUser` (`401 auth_required`) with `WHERE user_id = ?`.
   - `AuthService` handles `scrypt` accounts, `HttpOnly` cookies + Bearer tokens, session revocation, and full account deletion.
   - Browser sessions live only in the `HttpOnly` cookie; page scripts never see or store a token. The API still accepts a Bearer token. Sign-in attempts are limited, changes from another origin are refused, and pages carry a content security policy ([`security.ts`](file:///Users/abdallah/workspace/flaptap/backend/src/core/http/security.ts)).
   - `HistoryRepository` powers **Progress** and the storage tools in **Settings** (per-item and global cache clearing, progress reset, JSON export). `VocabularyService` runs the review (`mastery_level` 0–4, every answer kept in `review_events`).
   - A new table that holds personal data is added to the export and to every deletion in `data-lifecycle.service.ts` in the same change.
   - **Measured Practice Law:** [`practice-ledger.ts`](file:///Users/abdallah/workspace/flaptap/backend/src/core/database/practice-ledger.ts) (`practice_days`) is the only place practice is written, through `addPractice()`. Minutes are measured while something really plays, records or is reviewed (`FlaptapPracticeClock`, `watch-tracker.js`), capped by the server's clock, and never estimated. Days follow the learner's time zone. A day counts towards the streak from one finished item or one full minute; streaks are calculated on read.
2. **Blink-of-an-Eye Instant Open Path (Minimal Necessary Work Only)**
   - Pasting or opening a media link MUST execute **only** the strictly necessary minimum: auth check, fetch/load the raw transcript, deterministic sentence segmentation, and mount the player + transcript immediately.
   - Never block initial lesson open on AI analysis, AI review, deep lexical extraction, translation, config polling (`fetchShadowingConfig`), chat thread hydration, or vocabulary pre-fetching. Every optional/AI/API-heavy capability MUST run strictly on-demand after the lesson is visible.
3. **Zero Local Device Compute & Zero GPU-Burning UI Law (Mandatory for All AI Agents)**
   - **Never Consume User/Host Hardware for ML or Heavy Processing:** Flaptap is designed to run smoothly on any user device without pegging local CPU or GPU resources. Never enable or invoke local ML/STT inference (`faster_whisper`, local Whisper models, PyTorch, ONNX, local LLMs, or heavy local transcoding) on the user or host machine. Transcription and cognitive work must come exclusively from native provider subtitles/captions or direct cloud HTTPS APIs.
   - **Zero GPU-Heavy UI Animations:** Never ship animated large-radius CSS `filter: blur(>12px)` blobs, oversized animated SVG waves, multi-layer pulsing rings, or idle `requestAnimationFrame` loops on loaders or static panels. Loading states must use a single-layer lightweight CSS spinner respecting `prefers-reduced-motion`.
4. **Zero External Font or Render-Blocking Assets**
   - Native system font stacks (`SF Pro Display`, `SF Pro Text`, `SF Mono` via `design-tokens.css` — zero Google Fonts or external font CDN requests).

---

## 4. UI Architecture, Sidebar Governance & Brand System

- **Apple Liquid Glass & Tactile Design Tokens:** All styles consume [`design-tokens.css`](file:///Users/abdallah/workspace/flaptap/frontend/design-tokens.css) and [`apple-components.css`](file:///Users/abdallah/workspace/flaptap/frontend/apple-components.css) (`#F5F5F7` / `#FFFFFF` Light Mode, `#000000` / `#1C1C1E` OLED Dark Mode, `#0071E3` / `#0A84FF` accent).
- **Editorial Polish:** One outline icon set for the whole site, [`icons.svg`](file:///Users/abdallah/workspace/flaptap/frontend/icons.svg): 24px grid, 1.75px line, round ends. The only solid glyphs are the main play and pause button (`play-solid`, `pause-solid`). A chosen state is shown by the control's background, never by swapping to a filled icon. Always go through `FlaptapIcon()` or a sprite `<use>` — zero emojis, zero demo chips under inputs, zero purple AI gradients.
- **Localization & Bidi:** English (`en`, LTR) default UI with full `ar` (RTL), `es`, `fr`, `de`, `tr` support. Timestamp and IPA spans enforce `direction: ltr; unicode-bidi: isolate; font-variant-numeric: tabular-nums`.
- **Layouts & Modes:** the layouts are, in this order, **Immerse** (`frontend/immerse/`: the picture fills the screen, always dark, never remounts the player; the transcript is a window that moves, resizes, docks beside the video, or shrinks to one line or an icon), **Watch** (a large picture with the lines beside it, the default), **Echo** (one large line under the picture, for speaking along), **Study** (a wide page of lines beside a smaller picture) and **Read** (text only). Phones have Watch, Echo, Study and Read, and Immerse when held sideways. Earlier names are still understood in stored settings (`LEGACY_DESKTOP`, `LEGACY_MOBILE`). These are the only layouts; `reader-only` is reserved for the internal floating-video canvas. The modes `Shadow` and `Test` and the `Extract` action are the three large cards of the top bar (`.st-act`); modes switch in `0ms` without remounting the player. **Shadow is one unified transcript workspace**: `Drill` (sentence cards) and `Flow` (paragraphs / ideas / speakers / verbatim) are presentation surfaces, while `Translations`, `Coach` (prosody, connected speech, expressions) and `Lexicon` (A1–C2 words, idioms, structures, mounted in a drawer) are opt-in study layers. AI layers run strictly on explicit user action and hydrate from SQLite caches; no AI call fires on lesson open, surface switch, layer inspection, or drawer open.

### Sidebar Taxonomy, Naming & Brand Governance Law (Mandatory & Scalable)

Every AI agent modifying, renaming, or adding any workspace feature MUST follow this taxonomy and naming system so the sidebar stays cohesive, memorable, and scalable as Flaptap grows:

1. **Home, three groups and the footer**
   - **Home** (`/`, `home`): today against the goal, the streak, one next step with its reason, what to continue, new videos, and English today. Database only, no AI call; the outside feeds load afterwards and may be switched off.
   - **Learn** *(real English to work through)*:
     - `Playroom` (`/playroom`, `playroom`: any link or file, word-level playback, lenses, coach, translations, export) · `Content Max` (`/max`, `content-max`: channels, playlists, courses, Shorts and imported private lists such as Watch Later as tracked courses; every video opens in Playroom, one progress record per video is shared by all lists, and saved words go to `Vocabulary`)
   - **Practice** *(speaking, phrases and recall)*:
     - `Speaking` (`/speaking`), a hub with the tabs `Dialogues` (`/dialogue`), `Phonetics` (`/pronunciation`) and `Think Aloud` (`/think`)
     - `Phrases` (`/phrases`), a hub with the tabs `Phrase Miner` (`/extractor`), `Phrase Builder` (`/library`) and `Phrase Library` (`/phrases/library`, both stores together)
     - `Vocabulary` (`/vocabulary`): one review queue for words and phrases
   - **You**: `Progress` (`/progress`, section `history`) · `AI Chat` (`/chat`)
   - **Footer:** `AI Engines` (`/ai-engines`, with the model in use under the name) · `Settings` (`/settings`: preferences, storage, your data).
   - **Scaling Rule:** Put a new feature into the group of its **primary user job**. A sibling of an existing tool becomes a tab of its hub, not a sidebar item. A new group needs at least two items of a really different kind.
   - **Settings hold settings, Progress holds history.** Cache, export and deletion controls never go into a learning page.

2. **Brand Naming Contract (Short, Expressive, Parallel)**
   - **1–2 Words, ≤ 15 Characters:** Fits cleanly at `248px` desktop and `212px` tablet width without wrapping or truncation.
   - **Noun-First Functional Clarity:** Use concrete, memorable studio/tool nouns (`Playroom`, `Speaking`, `Phrases`, `Phrase Miner`, `Vocabulary`, `Progress`).
   - **Forbidden Patterns:** Never use imperative CTA verbs (`Generate...`, `Create...`), marketing taglines (`Anything to...`), or ampersands (`X & Y`) in sidebar labels.
   - **Cross-Surface Parity:** The sidebar label, topbar breadcrumb, `<title>`, section `<h1>`, `I18N` translations, and collapsed `data-tooltip` MUST all use the same canonical name.

3. **Zero-FOUC Refresh & Sidebar State Integrity**
   - **Pre-Paint Hydration:** Static HTML in [`index.html`](file:///Users/abdallah/workspace/flaptap/frontend/index.html) MUST NOT hardcode `.active` on a nav link or leave a page's `<section>` unhidden. Synchronous scripts resolve `data-sidebar="collapsed"`, the active `.sidebar-nav-link` and the visible `<section>` before first paint, so a hard refresh never flashes or jumps to item #1.
   - **Focus & Scroll Preservation:** Route sync (`FlaptapRouter.updateDocumentAndChrome`) updates `.active` and `aria-current="page"` and calls `scrollIntoView({ block: 'nearest' })` on initial/popstate load without stealing `document.activeElement`. Keyboard navigation supports `ArrowUp`/`ArrowDown`/`Home`/`End` across links and `Cmd+B` rail toggle.
   - **One Route List:** Pages, addresses, sub-addresses, old addresses, titles and hubs are registered only in [`routes.js`](file:///Users/abdallah/workspace/flaptap/frontend/shell/routes.js); the server and the browser both read it. Existing addresses keep working: a renamed page keeps its old name in `names` or `MOVED`. Query parameters and ids survive refreshes. Always use root-relative asset paths (`/styles.css`, `/home/home.js`).

4. **Modular Feature Encapsulation & Minimal Topbar**
   - Every feature lives in an isolated backend module (`backend/src/modules/<feature>/`) and an isolated frontend folder (`frontend/<feature>/`) talking to the shell solely via `FlaptapShell` (own pages) or `FlaptapWorkspace` (independent features), `FlaptapRouter`, `FlaptapAiEngines` and `FlaptapWordLookup`. The shell itself lives in `frontend/shell/`; feature code never goes there.
   - A page's markup is `frontend/<feature>/page.html`, put into `index.html` with `<!-- include … -->`. Its styles and scripts are listed once, in the `<template data-feature="…">` of `index.html`, and load when the page is first opened. Never add a feature's file to the page head.
   - A page registers with `Shell.feature(section, { open, close })` and loads its data in `open()`. Listeners that reload it check `Shell.isOpen(section)`, so nothing is requested twice at start.
   - Shared parts first: `.page-head`, `.panel`, `.empty-state`, `.hub-tabs`, `.lesson-card` (`frontend/shell/pages.css`, `widgets.js`). Tools open with a compact header, never a marketing headline.
   - Primary navigation lives exclusively in `.app-sidebar`. Never add horizontal nav tabs into `.workspace-topbar` (reserved for mobile drawer trigger, contextual breadcrumb, and global utilities: streak, UI language, theme, install, account).

### Real Derived Completion Law

- **Zero Manual Completion Overrides:** Never add container-level "Mark Complete" buttons or toggles on multi-item learning entities (`Phrase Miner` guides, `Phrase Builder` items, `Playroom`/`Dialogues`/`Phonetics` lessons, or `Progress` rows).
- **Strict Child Derivation:** A container is `Completed` (`done`) **if and only if** `totalItems > 0 && completedItems === totalItems` (`progress` when `completedItems > 0`, `new` when `0`). Backend repositories and frontend views must compute completion strictly from checked child items.

### Studio Layout Invariants

- **Independent Dual-Pane Desktop Scrolling (`> 768px`):** `.studio-body` locks to `100dvh` (`overflow: hidden`); `.studio-deck` and `.studio-canvas` scroll independently (`overflow-y: auto; overscroll-behavior: contain`) with `window.scrollY === 0`. Mobile (`<= 768px`) reverts to single-column document flow.
- **One Place That Plays:** Playroom is the only player of the site. A feature that has audio or video links to it with `FlaptapPlayroom.url({ from, lessonId | url | sourceId, at, back })` ([`frontend/playroom/open.js`](file:///Users/abdallah/workspace/flaptap/frontend/playroom/open.js)) and never mounts a player or builds the address itself (`test_handoff_unit.js` checks both). What one feature wants different goes into `FEATURES` of that file, never into a copy. Nothing plays before Play is pressed, and the back button leads to the page that handed over. Spoken examples of a word or phrase (browser speech) are not media and stay where they are.
- **Exact Picture:** the player takes the video's real proportions everywhere, without bars: `player.js` reports the ratio as `--ratio` and `data-video-shape`, and [`frontend/player/fit.css`](file:///Users/abdallah/workspace/flaptap/frontend/player/fit.css) is the only file that sizes the picture, one rule per layout. The bar below it has one row, or two under a tall picture (`.pb-one-row`, `.pb-two-rows`).
- **One Player Bar:** `frontend/player/` owns the only playback bar. Every layout shows the same bar (`#studio-control-bar`: transport left, tools right) and hides what does not fit with container queries — never add a per-layout copy. It also covers the provider's own title and controls, so the top bar must keep the source name and link.

---

## 5. All Screens Law (Mandatory for Every Agent and Every UI Change)

Flaptap is used on external monitors, MacBooks, laptops, iPads, Android tablets, iPhones and Android phones of every size. **Every UI change is designed and written for all of them from the start.** How much of that is tested, and when, is section 6.

1. **Design for every size first**
   - Decide how the feature looks on a phone, a phone on its side, a tablet, a laptop and a wide monitor before writing it. Small screens get a layout of their own, not a squeezed desktop; wide monitors use their room and keep lines of text readable.
   - Widths run from `320px` to `3840px`. Prefer fluid layout and container queries, so a part adapts to the room it really has. Shared breakpoints: `640` (phone, popups become bottom sheets), `768` (studio becomes one column), `960` (sidebar becomes a drawer), and `max-height: 550px` for a phone on its side.
   - Nothing scrolls sideways, is cut off, or sits under another control on any size. Every action on a large screen can also be reached on a small one.
2. **Touch and device floor ([`adaptive.css`](file:///Users/abdallah/workspace/flaptap/frontend/adaptive.css), loaded last on every page)**
   - A finger gets at least `40px`; text is never under `11px`; form fields use `16px` on touch so iPhones do not zoom in. These come from `adaptive.css`: extend it there, never override it in a feature.
   - Nothing depends on hover alone. Drag, resize and right-click always have a tap alternative.
   - Respect notches (`env(safe-area-inset-*)`), use `dvh` instead of `vh`, and remember the on-screen keyboard.
   - Check both directions (English and Arabic) and both themes on small and large screens.
3. **Test it at the right moment**
   - Finishing a change: `npm run check` opens the pages it touched on a phone, a tablet and a laptop. That is enough to call it done.
   - The full matrix (27 screens, then Arabic and dark) runs in `npm run check:release`, before a deploy. Run it earlier only for a redesign of the shell, `adaptive.css` or the design tokens, or when the user asks.
   - The audit cannot judge beauty: look once, at the end, at a part whose look has changed. A change that nobody can see needs no look.
   - A new page, dialog, drawer or state is added to the page list in [`scripts/audit_screens.js`](file:///Users/abdallah/workspace/flaptap/scripts/audit_screens.js) in the same change, and a new frontend folder to `AREAS` in [`scripts/check.js`](file:///Users/abdallah/workspace/flaptap/scripts/check.js).

---

## 6. Verification & Hygiene

Checks run in stages, so an edit is never held up by a check that belongs to a release. Each stage is one command, and its parts already run side by side.

| Moment | Command | What runs | Time |
| :--- | :--- | :--- | :--- |
| While editing | `npm test -- <name>` | the one suite that covers the edit | seconds |
| Task finished | `npm run check` | unit suites, plus the journeys and screens the changed files touch | about a minute |
| Push | the git hook runs `npm run check:push` | build, all unit suites, all journeys | about a minute |
| Before a deploy | `npm run check:release` | the push checks, then every page on 27 screens, twice | many minutes, run in the background |

- Run `npm run check` once, when the task is finished, not after every edit. Do not repeat a check that passed unless the code it covers has changed.
- A failing check is fixed, never skipped: no `--no-verify`, no deleted assertion.
- After cloning: `npm install` turns the git hook on.
- Journeys run on an isolated server with a temporary database (`scripts/lib/test_server.js`), stored transcripts and `scripts/fixtures/mock_ai_provider.js`. A test never talks to port 3333, a real account, or YouTube.
- A new route, table, page or user journey comes with its check in the same change.
- Never commit `.env`, API keys, `data/*.sqlite*`, or temporary artifacts.
