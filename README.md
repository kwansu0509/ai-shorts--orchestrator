# AI Shorts Orchestrator

A multi-agent AI pipeline that turns a single topic into a finished vertical video (YouTube
Shorts / Instagram Reels) about classical music: pick a piece, write the script, fact-check it,
choose and cut the music, synthesize narration, design the visuals, render with Remotion, review
the result, and prepare the upload — with a human approval gate before anything is published.

Nine Claude Code subagents hand work to each other through files in one project folder, a local
dashboard shows the pipeline live, and deterministic Node tools do the media work.

```
/shorts Mozart Requiem, Puccini Tosca, Beethoven Symphony No. 5
```

> **Demo project.** `Classic Shorts Demo` is a placeholder channel name, and the sample data in
> `company/` (upload history, reference channels, performance notes) is example data, not a real
> channel's statistics. No credentials, tokens, recordings of anyone's voice, or personal accounts
> are part of this repository.

## Why it is built this way

- **Agents plan, tools execute.** Each agent only writes JSON artifacts and calls a small set of
  deterministic `node tools/*.mjs` commands. Encoding, cutting, rendering and API calls live in
  code that is testable, so an agent cannot "narrate" a successful render that never happened.
- **Files are the contract.** Every step reads the previous step's file
  (`01_brief.json` → `02_script.json` → … → `09_metadata.json`) and writes its own, validated
  against `company/schemas/*.json`. The file system is the message bus; there is no shared memory
  to drift.
- **A human presses the last button.** The uploader only prepares metadata; the dashboard shows the
  finished video and an **[Upload approval]** button, and only that click starts the YouTube /
  Instagram upload. Agents run under a Claude Code permission profile that denies every auth and
  upload command (`.claude/settings.json`).
- **Rework instead of bluffing.** Each stage has an explicit status (`working` / `done` /
  `failed`), reviewers can send a video back to a named stage, and the orchestrator stops after a
  rework limit instead of looping.

## The nine agents

| # | Agent | Does | Output |
|---|---|---|---|
| 1 | `topic-planner` | Narrows a topic to **one piece + one angle**, checks the recording / score library, limits the video to one question and one answer | `01_brief.json` |
| 2 | `script-writer` | Per-scene narration, on-screen text, music cues, visual instructions, a rotating comment-inviting ending | `02_script.json` |
| 3 | `fact-checker` | Claim-by-claim sources and verdicts, marks interpretations, TTS-safe reading text | `03_factcheck.json`, `03_script_final.json` |
| 4 | `music-selector` | Cuts the chosen section of a licensed recording (A) or synthesizes from a MusicXML score (B, instrumental only) | `04_music.json`, `04_audio/` |
| 5 | `narrator` | Local TTS per scene, optional Whisper alignment of the captions to what was actually heard | `05_narration.json` |
| 6 | `visual-designer` | Scene components, score images, AI-generated illustrations | `06_visuals.json` |
| 7 | `video-editor` | Assembles and renders a 1080×1920 MP4 with Remotion, checks length and loudness | `07_render/final.mp4` |
| 8 | `qa-reviewer` | Fact, license, safe-area, hook and "repetitive content" checks; pass or return to a stage | `08_review.json` |
| 9 | `uploader` | Title, description (with credits), tags, pinned-comment draft — then waits for human approval | `09_metadata.json` |

The orchestrator itself is the `/shorts` skill in `.claude/skills/shorts/SKILL.md`: it builds a
queue from the topics, calls the agents in order, verifies each stage's status with
`node tools/status.mjs`, and applies the branch rules (skip a piece with no usable recording,
send a rejected script back to stage 2, stop after three rejections).

## Architecture

```
/shorts (orchestrator skill)
   │  queue.json → one project per topic
   ▼
projects/<id>/            ← all handoff happens here
   01_brief.json  02_script.json  03_script_final.json  04_music.json
   05_narration.json  06_visuals.json  07_render/final.mp4
   08_review.json  09_metadata.json  status.json
   │
   ├── tools/*.mjs           deterministic media + API tools (ffmpeg, Remotion, YouTube, …)
   ├── company/*.json, *.md  channel guide, brand, schemas, checks
   └── video/src/*.tsx       Remotion composition: scenes, captions, character, theme
        │
        ▼
dashboard/ (local server, http://127.0.0.1:4300) — live status, preview, library review, approval
```

- `tools/` — one command per job: `tts.mjs`, `align.mjs`, `music-bed.mjs`, `edit.mjs`,
  `render.mjs`, `loudness.mjs`, `library-fill.mjs`, `collect-commons.mjs`, `niche-watch.mjs`,
  `metrics.mjs`, `upload.mjs`, and so on.
- `video/src/` — the Remotion composition: `Short.tsx` (timeline), `Caption.tsx` (word-level
  karaoke captions), scene components under `scenes/`, a mascot character, and the theme.
- `dashboard/` — a small Node HTTP server with no framework: project list, per-stage status,
  phone-sized video preview, recording library review, next-piece suggestions, performance tab.

## Requirements

- **Node.js 22.18+** and **ffmpeg** on `PATH` (`ffmpeg -version` must work)
- **Claude Code**, with the Remotion plugin installed (in Claude Code: `/plugin` → *Remotion*)
- Optional, for the full production setup: a local TTS server (e.g. Qwen3-TTS) or any TTS command,
  OpenAI Codex CLI for image generation, `yt-dlp` for the reference-channel watcher

## Quick start

```bash
git clone <this repository>
cd ai-shorts-orchestrator
npm install
npm test            # node:test suite; the first run downloads Remotion's browser

npm run dashboard   # terminal 1 → http://127.0.0.1:4300
claude              # terminal 2, in the same folder
/shorts Bach Minuet in G major
```

Out of the box, narration and images are **mock** (silent audio, grey frames) so the pipeline can
be exercised without any account or API key. Production mode refuses to run on mock, so a silent
video cannot be uploaded by accident. Copy an example config to make it real:

```bash
copy config\tts.qwen3.example.json config\tts.local.json          # Windows
cp config/tts.qwen3.example.json config/tts.local.json            # macOS/Linux
```

## Configuration

Everything personal lives in `config/*.local.json`, which is git-ignored and therefore survives
`git pull` / `git stash`; the committed `config/*.json` files are mock defaults.

| File | Purpose |
|---|---|
| `config/tts.local.json` | Narration engine: `http` (local TTS server), `command` (any script), `mock` |
| `config/imagegen.local.json` | Image engine: `codex` (OpenAI Codex CLI) or `mock` |
| `config/align.local.json` | Optional Whisper caption alignment (`tools/whisper.mjs`) |
| `config/upload.local.json` | YouTube privacy/category, Instagram toggles |
| `config/backup.local.json` | Backup destination and "back up after every upload" |
| `config/youtube-credentials.json`, `config/youtube-token.json` | OAuth client and token (**never committed**) |
| `config/instagram-token.json` | Instagram Graph API token (**never committed**) |

Ways to supply narration:

- **HTTP server** — point `http.url` at a local TTS server; responses may be raw audio, JSON with
  base64 audio, or JSON with a file path.
- **Command** — `{textfile}` and `{outfile}` placeholders, works with any script.
- **Qwen3-TTS voice cloning** — `tts-servers/qwen3/server.py` wraps the model in a small HTTP
  server; on Windows `start-qwen3.bat` starts it from a 3–10 second reference clip in `voice/`.
  `voice/` is git-ignored because it holds a real person's voice.

YouTube upload: create a Google Cloud project, enable **YouTube Data API v3** and **YouTube
Analytics API**, create a *Desktop app* OAuth client, save it as
`config/youtube-credentials.json`, then run `npm run auth:youtube`. The dashboard's performance tab
reads per-video views and retention through `node tools/metrics.mjs fetch`.

## Music, licenses and quality gates

- Recordings come from a curated library (`assets/recordings/catalog.json`) or are collected from
  Wikimedia Commons (public domain / CC0 / CC BY only) into a **review queue** — a human has to
  listen and approve each one in the dashboard before it can be used.
- Vocal works always use a real recording; instrumental works may fall back to score synthesis
  (MusicXML → FluidSynth or a built-in synth) when no recording is licensed and available.
- The QA agent checks credits, AI-image disclosure, YouTube's "inauthentic content" rules
  (`company/originality-checklist.md`: repeated hooks, repeated layouts, missing musical detail)
  and the right-side safe area of a Short.

## Tests

```bash
npm test
```

`node --test` across `tests/*.test.mjs`: pipeline status transitions and rework rules, schema
validation, TTS HTTP/command adapters, caption timing and emphasis, audio cutting, music ducking,
Remotion edit-spec building, dashboard endpoints, upload guards, library review, niche watch,
metrics merging, path-traversal guards, Windows-specific behaviour. The suite is written to run on
Windows (Powershell/cmd paths, `start-qwen3.bat`) as well as macOS and Linux.

## Project layout

```
.claude/agents/           the nine subagents
.claude/skills/shorts/    the /shorts orchestrator
company/                  channel guide, brand config, JSON schemas, checklists
tools/                    deterministic tools the agents may call
video/                    Remotion composition (scenes, captions, character)
dashboard/                local dashboard server + front end
assets/                   recording/score catalogs, soundfont catalog, brand sting
tts-servers/qwen3/        optional Qwen3-TTS HTTP wrapper
docs/                     design spec and implementation plan (Korean)
tests/                    node:test suite and fixtures
projects/<id>/            one video's workspace (git-ignored)
```

Agent prompts, the channel guide and the design docs are written in Korean, because the videos
this pipeline was built for are Korean-language shorts about classical music. The code, schemas and
tool interfaces are language-agnostic — swapping `company/channel-guide.md` and the prompt language
is enough to target another language.

## License

MIT — see [LICENSE](LICENSE).

Note on dependencies: [Remotion](https://www.remotion.dev/) is free for individuals and companies of
up to three people and requires a company license above that; check its terms before commercial use.
