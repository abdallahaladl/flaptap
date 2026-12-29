# Flaptap — Architectural Constitution & Agentic Directives (`AGENTS.md`)

> **MANDATORY CONSTITUTIONAL LAW FOR FLAPTAP**
>
> Cognitive linguistic work is executed **only** through the **AI engine the user chose** (`AiEnginesModule` behind the `AntigravityService` facade): the agents Antigravity, Claude Code, Codex and OpenCode, or an API link to any provider. Never run local ML/LLM models or static regex wordlists. Application code handles deterministic plumbing: caption extraction, millisecond sentence/paragraph alignment, clean URL routing, SQLite persistence, authentication, and UI rendering.

---

## 1. AI Engines & Control Center

1. **One facade, many engines (`backend/src/modules/ai-engines/`)**
   - Every AI feature calls [`AntigravityService`](file:///Users/abdallah/workspace/flaptap/backend/src/modules/antigravity/antigravity.service.ts) (`executeChat`, `chatJson`). It picks the engine for that person and feature, tries their backups in order, and logs each attempt. Features never talk to a program or provider themselves and never name an engine in prompts or errors; use `activeEngine()` and `unavailableMessage()`.
   - **Agents** run as programs on the host with the user's own sign-in (`ai-engines.agents.service.ts`). **Links** are plain HTTPS in four wire formats: OpenAI Chat, OpenAI Responses, Anthropic Messages, Gemini (`ai-engines.http.service.ts`). An agent can also run on a link. Claude Code, Codex and OpenCode never load the user's personal rules, plugins or memory (`AGENTS.md`, `CLAUDE.md`), which would leak into answers.
   - Antigravity is the default. Its models, quotas, MCP servers, plugins and schema settings sync live from `agy`; it runs inside `data/antigravity-runtime/`. A model it renames is replaced by a live one automatically.
   - Models, thinking levels and defaults come from live lists and the public model catalog, never from hardcoded lists.
2. **Money, keys and safety**
   - Backups are empty until the user adds one. Never send a request to an engine the user did not choose.
   - A streamed answer that already started is never repeated on another engine.
   - Keys are encrypted at rest (`ai-engines.vault.ts`), never returned to the browser or written to logs, and never follow a link to another host. Private and loopback addresses work only from the computer that runs Flaptap.
   - Requests carrying transcripts or other outside text run with `textOnly` (no tools).
3. **Control Center (`/ai-engines`, `/ai-engines/:id`) and the switcher**
   - All engine settings live on this page ([`frontend/ai-engines/`](file:///Users/abdallah/workspace/flaptap/frontend/ai-engines/)). `/ai-engines/antigravity` hosts Antigravity's own panel; the old `/antigravity` address redirects there.
   - Features mount only the shared badge, `FlaptapAiEngines.mount(slot)`, which opens the one-click switcher. Never add a model or provider selector inside a feature.
   - Switching applies from the next request, with no reload. Status and page data must never wait for a program to start.
   - Tests use `scripts/fixtures/mock_ai_provider.js`, never a real account.
4. Connected speech, idioms, contextual vocabulary, prosody coaching, translations, dialogues, and phonetics workouts must remain 100% model-authored via engineered prompts.

---

## 2. Cognitive, Segmentation & Playback Contracts

| Feature | Owner | Contract |
| :--- | :--- | :--- |
| **Dynamic AI Coach & Word Lookup** | `MediaHubAnalysisService` | Verbatim-grounded Connected Speech (IPA + mouth mechanics), Expressions/Idioms, Key Vocabulary, Prosody Brief, and Contextual Word Definitions. |
| **Lenses (Extraction)** | `LensService` (`media-hub/lenses/`) | User-editable extraction templates (tech terms, fillers, idioms, any custom idea) over a chosen part of a video. Every finding must match the transcript verbatim and carries its millisecond range. Finished ranges are stored per lens and never requested again. Levels and registers are display filters, never new AI calls. All lens requests run with `textOnly` (no tools). |
| **World-Language Translation** | `MediaHubTranslationService` | Translate spoken English into 170+ languages (`ar` default). Standard register; preserve names and technical terms in Latin script (`<bdi class="tech-loanword" dir="ltr">` for RTL). |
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
   - `HistoryRepository` & `VocabularyService` power the **Activity & Cache** control center (per-item & global cache clearing, `force` re-extraction, progress reset, bulk operations, JSON backup export) and SRS flashcards (`mastery_level` 0–4).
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
- **Studio Docking & Modes:** **Theater** (`62%` video / `38%` canvas), **Mirror** (`40%` canvas / `60%` video), **Focus** (one large sentence under the picture), **Minimal** (text only) and **Cinema** (`frontend/cinema/`: the picture fills the screen, always dark, never remounts the player; the transcript is a window that moves, resizes, docks beside the video, or shrinks to one line or an icon) are the selectable desktop layouts; `reader-only` is reserved for the internal floating-video canvas. The 3 client-side modes (`Shadow` | `Listen` | `Notes`) switch in `0ms` without remounting the player. **Shadow is one unified transcript workspace**: `Drill` (sentence cards) and `Flow` (paragraphs / ideas / speakers / verbatim) are presentation surfaces, while `Translations`, `Coach` (prosody, connected speech, expressions) and `Lexicon` (A1–C2 words, idioms, structures, mounted in a drawer) are opt-in study layers. AI layers run strictly on explicit user action and hydrate from SQLite caches; no AI call fires on lesson open, surface switch, layer inspection, or drawer open.

### Sidebar Taxonomy, Naming & Brand Governance Law (Mandatory & Scalable)

Every AI agent modifying, renaming, or adding any workspace feature MUST follow this taxonomy and naming system so the sidebar stays cohesive, memorable, and scalable as Flaptap grows:

1. **Three-Pillar Scalable Category Architecture**
   - **Studio** *(Active Speaking & Drill Studios — sessions that open in `/studio`)*:
     - `Media Hub` (`/`, `media-hub` — unified universal media ingest, upload, millisecond word playback, Deep Lexical Extract workbench, AI Verbatim Review, multi-speaker/ideas/raw views, Coach, translations & 7-format export) · `Dialogues` (`/dialogue`, `dialogue`) · `Phonetics` (`/pronunciation`, `pronunciation`) · `Content Plus` (`/plus`, `content-plus` — turns channels, playlists, courses, Shorts and imported private lists such as Watch Later into tracked courses; every video opens in the studio, one progress record per video is shared by all lists, and saved words go to `Vocabulary`)
   - **Lab** *(Phrase Extraction & Phrase Authoring Tools)*:
     - `Phrase Miner` (`/extractor`, `american-extractor`) · `Phrase Builder` (`/library`, `learning-library`)
   - **Workspace** *(Personal Memory, Progress, Cache & System Control)*:
     - `Vocabulary` (`/vocabulary`, `vocabulary`) · `Activity` (`/history`, `history`)
   - **Footer Control Dock:** `AI Engines` (`/ai-engines`; a click opens the switcher, Cmd-click opens the page) and the rail shortcut hint.
   - **Scaling Rule:** Place any new feature into the pillar matching its **primary user job** (`Studio` = live speaking practice, `Lab` = media/text processing & generation, `Workspace` = personal data, recall & settings). Only create a new category if a pillar grows beyond 4–5 items OR a feature introduces a fundamentally distinct domain (e.g., `Community` or `Curriculum`) with at least 2 sibling items — **never create a 1-item orphan group**.

2. **Brand Naming Contract (Short, Expressive, Parallel)**
   - **1–2 Words, ≤ 15 Characters:** Fits cleanly at `248px` desktop and `212px` tablet width without wrapping or truncation.
   - **Noun-First Functional Clarity:** Use concrete, memorable studio/tool nouns (`Media Hub`, `Dialogues`, `Phonetics`, `Phrase Miner`, `Phrase Builder`, `Vocabulary`, `Activity`).
   - **Forbidden Patterns:** Never use imperative CTA verbs (`Generate...`, `Create...`), marketing taglines (`Anything to...`), or ampersands (`X & Y`) in sidebar labels.
   - **Cross-Surface Parity:** The sidebar label, topbar breadcrumb, `<title>`, section `<h1>`, `I18N` translations, and collapsed `data-tooltip` MUST all use the same canonical name.

3. **Zero-FOUC Refresh & Sidebar State Integrity**
   - **Pre-Paint Hydration:** Static HTML in [`index.html`](file:///Users/abdallah/workspace/flaptap/frontend/index.html) MUST NOT hardcode `.active` on the first nav link or leave `#section-lessons` unhidden. Synchronous `<head>` + inline shell scripts resolve `data-sidebar="collapsed"`, active `.sidebar-nav-link`, and visible `<section>` before first paint so hard refreshes (`Cmd+R` / `F5`) never flash or jump focus to item #1.
   - **Focus & Scroll Preservation:** Route sync (`FlaptapRouter.updateDocumentAndChrome`) updates `.active` and `aria-current="page"` and calls `scrollIntoView({ block: 'nearest' })` on initial/popstate load without stealing `document.activeElement`. Keyboard navigation supports `ArrowUp`/`ArrowDown`/`Home`/`End` across links and `Cmd+B` rail toggle.
   - **Clean URL & Sub-Route Preservation:** All routes and sub-routes (`/feature`, `/feature/subview`, `/feature/:id`) MUST be registered in both [`frontend-routes.ts`](file:///Users/abdallah/workspace/flaptap/backend/src/core/config/frontend-routes.ts) and [`router.js`](file:///Users/abdallah/workspace/flaptap/frontend/router.js), preserving `docId`, `noteId`, and query params across refreshes and canonicalization. Always use root-relative asset paths (`/styles.css`, `/feature.js`).

4. **Modular Feature Encapsulation & Minimal Topbar**
   - Every feature lives in an isolated backend module (`backend/src/modules/<feature>/`) and isolated frontend module (`frontend/<feature>/`) talking to the shell solely via `FlaptapWorkspace`, `FlaptapRouter`, `FlaptapAiEngines`, and `FlaptapWordLookup` — never dump large feature code into `frontend/app.js`.
   - Primary navigation lives exclusively in `.app-sidebar`. Never add horizontal nav tabs into `.workspace-topbar` (reserved for mobile drawer trigger, contextual breadcrumb, and global utilities: streak, UI language, theme, install, account).

### Real Derived Completion Law

- **Zero Manual Completion Overrides:** Never add container-level "Mark Complete" buttons or toggles on multi-item learning entities (`Phrase Miner` guides, `Phrase Builder` items, `Media Hub`/`Dialogues`/`Phonetics` lessons, or `Activity` rows).
- **Strict Child Derivation:** A container is `Completed` (`done`) **if and only if** `totalItems > 0 && completedItems === totalItems` (`progress` when `completedItems > 0`, `new` when `0`). Backend repositories and frontend views must compute completion strictly from checked child items.

### Studio Layout Invariants

- **Independent Dual-Pane Desktop Scrolling (`> 768px`):** `.studio-body` locks to `100dvh` (`overflow: hidden`); `.studio-deck` and `.studio-canvas` scroll independently (`overflow-y: auto; overscroll-behavior: contain`) with `window.scrollY === 0`. Mobile (`<= 768px`) reverts to single-column document flow.
- **One Player Bar:** `frontend/player/` owns the only playback bar. Every layout shows the same bar (`#studio-control-bar`: transport left, tools right) and hides what does not fit with container queries — never add a per-layout copy. It also covers the provider's own title and controls, so the top bar must keep the source name and link.

---

## 5. All Screens Law (Mandatory for Every Agent and Every UI Change)

Flaptap is used on external monitors, MacBooks, laptops, iPads, Android tablets, iPhones and Android phones of every size. **Every UI change is designed, written and tested for all of them in the same piece of work.** The user never has to ask for it, and a change that was only seen on one screen is not done.

1. **Design for every size first**
   - Decide how the feature looks on a phone, a phone on its side, a tablet, a laptop and a wide monitor before writing it. Small screens get a layout of their own, not a squeezed desktop; wide monitors use their room and keep lines of text readable.
   - Widths run from `320px` to `3840px`. Prefer fluid layout and container queries, so a part adapts to the room it really has. Shared breakpoints: `640` (phone, popups become bottom sheets), `768` (studio becomes one column), `960` (sidebar becomes a drawer), and `max-height: 550px` for a phone on its side.
   - Nothing scrolls sideways, is cut off, or sits under another control on any size. Every action on a large screen can also be reached on a small one.
2. **Touch and device floor ([`adaptive.css`](file:///Users/abdallah/workspace/flaptap/frontend/adaptive.css), loaded last on every page)**
   - A finger gets at least `40px`; text is never under `11px`; form fields use `16px` on touch so iPhones do not zoom in. These come from `adaptive.css`: extend it there, never override it in a feature.
   - Nothing depends on hover alone. Drag, resize and right-click always have a tap alternative.
   - Respect notches (`env(safe-area-inset-*)`), use `dvh` instead of `vh`, and remember the on-screen keyboard.
   - Check both directions (English and Arabic) and both themes on small and large screens.
3. **Test it before saying it is done**
   - While working: `npm run audit:screens -- --quick --page=<page>` (nine screens).
   - Before finishing: `npm run audit:screens -- --page=<page>` on all 27 screens, then again with `--lang=ar --theme=dark`. For a change to shared styles, the shell or the player, leave out `--page`. Split long runs with `--shard=1/3`. It must report `0 problems`.
   - The audit cannot judge beauty: also open the page in a browser at a phone, a tablet, a laptop and a monitor size, use it, and look at it.
   - A new page, dialog, drawer or state is added to the page list in [`scripts/audit_screens.js`](file:///Users/abdallah/workspace/flaptap/scripts/audit_screens.js) in the same change.
   - The final report names the sizes that were checked and anything that was not.

---

## 6. Verification & Hygiene

- Typecheck & build: `npm run build` (`cd backend && npm run build`)
- Offline timing unit suite: `npm run test:timing`
- Feature unit suites: `npm run test:extractor:unit` · `npm run test:content-plus:unit` · `npm run test:media-hub:unit` · `npm run test:lenses:unit` · `npm run test:ai-engines:unit`
- Every page on every screen: `npm run audit:screens` (section 5)
- Full production E2E suite: `npm run test:e2e`
- Never commit `.env`, API keys, `data/*.sqlite*`, or temporary artifacts.
