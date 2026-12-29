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

**Studio**
- **Media Hub** (`/`): open a video or upload, and practice it sentence by sentence with exact word timing. Translations, coaching and lenses run only when you ask for them.
- **Dialogues** (`/dialogue`) and **Phonetics** (`/pronunciation`): generate realistic conversations and pronunciation workouts.
- **Think Aloud** (`/think`): timed speaking practice.
- **Content Plus** (`/plus`): turn channels, playlists, courses, Shorts and saved lists such as Watch Later into courses, with progress for every video.

**Lab**
- **Phrase Miner** (`/extractor`): pull idioms, phrasal verbs and connected speech out of a video, article, file or screenshot.
- **Phrase Builder** (`/library`): build phrase sets around a topic.

**Workspace**
- **AI Chat**, **Vocabulary** with spaced repetition, and **Activity** with progress, cache control and export.

**Player**: Theater, Mirror, Focus, Minimal and Cinema layouts share one player that never reloads. The interface is available in English, Arabic (RTL), Spanish, French, German and Turkish.

## AI engines

Every AI feature uses the engine picked on the **AI Engines** page (`/ai-engines`). Switching takes one click and applies from the next request.

| Kind | Options |
| --- | --- |
| Agents on this computer | Antigravity (default), Claude Code, Codex, OpenCode |
| API links | OpenRouter, OpenAI, Anthropic, Gemini and any provider with a compatible API |

- Paste a key, a link, a code example or a provider name; Flaptap finds the format, checks the key and suggests a model.
- Speed presets, per-feature engines, ordered backups and detailed settings are optional. No backup is used until you add one.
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
skills/                 Python helpers for captions and audio
scripts/                tests and maintenance scripts
data/                   local database and caches (never committed)
```

`AGENTS.md` holds the rules for changing this codebase.

## Tests

```bash
npm run test:ai-engines:unit
npm run test:media-hub:unit
npm run test:lenses:unit
npm run test:content-plus:unit
npm run test:timing
```

The unit suites run offline. `npm run test:e2e` needs a running server and a working AI engine.
