---
title: Flaptap Spoken English Studio
emoji: 🎙️
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 3333
pinned: true
---

# Flaptap — Spoken English Studio

Learn real spoken American English from videos, playlists, generated dialogues and pronunciation workouts, with word-level timing and the AI engine you choose.

## What it does

**Home** (`/`) shows today's measured minutes against your goal, your streak, one next step, what to continue, and new videos from the channels you follow.

**Learn**
- **Playroom** (`/playroom`): open a video or upload, and practice it sentence by sentence with exact word timing. Everything on the site that plays audio or video opens here. Translations, coaching and lenses run only when you ask for them.
- **Content Max** (`/max`): turn channels, playlists, courses, Shorts and saved lists such as Watch Later into courses, with progress for every video.

**Practice**
- **Speaking** (`/speaking`): Dialogues, Phonetics and Think Aloud.
- **Phrases** (`/phrases`): Phrase Miner pulls idioms, phrasal verbs and connected speech out of a video, article, file or screenshot. Phrase Builder builds sets around a topic. Phrase Library holds both.
- **Vocabulary** (`/vocabulary`): saved words and phrases in one spaced review.

**You**
- **Progress** (`/progress`): minutes of listening, speaking and recall, measured while you practice and never estimated.
- **AI Chat** (`/chat`) and **Settings** (`/settings`) for goal, languages, storage, export and deletion.

**Player**: the layouts Immerse, Watch, Echo, Study and Read share one player that never reloads and always has the exact shape of the video. The interface is available in English, Arabic (RTL), Spanish, French, German and Turkish.

## AI engines

Every AI feature uses the engine picked on the **AI Engines** page (`/ai-engines`). Every AI action shows which AI will answer; a click on it opens this page. A change applies from the next request.

| Kind | Options |
| --- | --- |
| Agents on this computer | Antigravity (default), Claude Code, Codex, OpenCode |
| API links | OpenRouter, OpenAI, Anthropic, Gemini and any provider with a compatible API |

- Paste a key, a link, a code example or a provider name; Flaptap finds the format, checks the key and suggests a model.
- Speed presets, per-feature engines, ordered backups and detailed settings are optional. No backup is used until you add one.
- Every screen shows the provider, the exact model and the effort in use. New, renamed and withdrawn models are found by themselves, and nothing is swapped without telling you.
- Set `FLAPTAP_AI_AGENTS=off` to run on API links alone.
- Keys are encrypted at rest and are never sent back to the browser.

## Quick start

You need **Node.js 22.5 or newer** and **Python 3.11 or newer**.

```bash
cd backend && npm install && cd ..
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env
npm run build
npm start
```

Open `http://localhost:3333`, create an account, then choose an engine on the AI Engines page.

On macOS, `npm run prod:start`, `prod:restart` and `prod:status` run Flaptap as a background service. For servers there are a `Dockerfile`, `docker-compose.yml`, `render.yaml` and `fly.toml`; agents need to be installed on the host, so API links are the simplest choice there.

## Project layout

```text
backend/src/core/       database, configuration, captions, sentence segmentation
backend/src/modules/    one folder per feature; ai-engines and antigravity run all AI requests
frontend/               plain HTML, CSS and JavaScript, one folder per feature
frontend/shell/         navigation, addresses, sign-in and the parts every page shares
skills/                 Python helpers for captions and audio
scripts/                tests and maintenance scripts
data/                   local database and caches (never committed)
```

`AGENTS.md` holds the rules for changing this codebase.

## Tests

```bash
npm run check           # what your change needs, about a minute
npm run check:push      # build, all unit suites and all journeys; the git hook runs it before a push
npm run check:release   # the same, then every page on 27 screens; run it before a deploy
```

All of them start their own server with a temporary database and a stand-in AI provider. No account, API key or running Flaptap is needed.
