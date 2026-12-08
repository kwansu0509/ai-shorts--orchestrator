# 쇼츠 컴퍼니 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Claude Code "company" of 9 subagents that turns a topic into a Korean classical-music Short (rendered MP4 + metadata), with deterministic Node tools, a Remotion video project, and a local dashboard that approves and uploads.

**Architecture:** Claude Code subagents (`.claude/agents/*.md`) do the judgment work and hand off through JSON/media files in `projects/<id>/`. Every mechanical step (status, validation, audio, score, TTS, image, edit timeline, render, upload, queue) is a Node CLI in `tools/` that prints JSON to stdout and exits non‑zero on failure. A `/shorts` skill orchestrates; a dashboard server reads the same files.

**Tech Stack:** Node 22 (ESM, `node:test`), Remotion 4.0.x + React, verovio (npm), @tonejs/midi, ajv, @fontsource/noto-sans-kr, googleapis, ffmpeg/ffprobe (system).

**Spec:** `docs/superpowers/specs/2026-11-22-shorts-company-design.md`

## Global Constraints

- Language of all user-facing copy (agent prompts, dashboard UI, channel docs): Korean. Code identifiers: English.
- Every artifact JSON has `"lang": "ko"` where the spec schema shows it.
- Video: 1080×1920, 30 fps, default max 60 s.
- Every tool: `node tools/<name>.mjs ...` → single JSON object on stdout; on failure, `{"ok":false,"error":"..."}` on stdout and exit code 1. Never report success on failure.
- Repo root is resolved from env `SHORTS_ROOT` if set, else the repo directory (tests use temp roots).
- All JSON writes are atomic (write `*.tmp` then `rename`).
- Vocal piece (`piece.vocal === true`) must never use audio mode `B` — enforced in validation.
- Allowed auto‑collected licenses: Public domain, CC0, CC BY (any version). Reject CC BY‑SA, any NC/ND, unknown.
- Engines default to `mock` (TTS, imagegen) and upload privacy defaults to `"private"`.
- Uploads happen only from the dashboard after approval; agents never call the upload tool.
- Dashboard binds `127.0.0.1:4300`.
- `projects/`, `queue/`, `assets/recordings/auto/`, `config/youtube-*.json` are git‑ignored.
- Remotion browser: if env `SHORTS_BROWSER` is set, pass it as `browserExecutable` (container: `/opt/pw-browsers/chromium`).

## Review Focus

1. Long Korean lines (no spaces, 30+ chars) on screen → text must shrink/wrap, never overflow the 1080 px frame. Test in Task 9.
2. Script audio range beyond the recording's length → `audio-cut` fails with a clear error, not a silent short clip. Test in Task 4.
3. Approving twice / approving a project not awaiting approval → second call 409, uploader runs at most once. Test in Task 11.
4. TTS server down or hanging → tool fails within `timeout_sec`, stage marked failed, no hang. Test in Task 6.
5. Dashboard file route with `../` → refused (403), never serves outside the project directory. Test in Task 11.

---

## File Structure

```
package.json, .gitignore
tools/lib/paths.mjs        ROOT, projectDir(id), readJson/writeJsonAtomic
tools/status.mjs           project status.json
tools/validate.mjs         artifact schemas + cross rules (schemas in company/schemas/*.json)
tools/library.mjs          recordings/scores catalogs
tools/collect-commons.mjs  Wikimedia Commons auto-collection
tools/audio-cut.mjs        cut/fade/probe
tools/score-render.mjs     MusicXML → SVG + MIDI + timemap (verovio)
tools/synth.mjs            MIDI → WAV (fluidsynth if present, else builtin)
tools/tts.mjs              mock | http | command
tools/imagegen.mjs         mock | codex
tools/edit.mjs             build 07_edit.json timeline
tools/render.mjs           Remotion bundle + render
tools/queue.mjs, tools/history.mjs
tools/upload-youtube.mjs, tools/auth-youtube.mjs
video/src/{index.ts,Root.tsx,Short.tsx,Caption.tsx,fit.ts}, video/src/scenes/*.tsx, video/src/scenes/types.json
dashboard/server.mjs, dashboard/public/{index.html,app.js,style.css}
company/{channel-guide.md,originality-checklist.md}, company/schemas/*.json
config/{tts.json,imagegen.json,upload.json}
assets/{recordings,scores,soundfonts}/catalog.json, assets/scores/samples/bach-minuet-g.musicxml
.claude/agents/01..09-*.md, .claude/skills/shorts/SKILL.md, .claude/settings.json
tests/*.test.mjs, tests/fixtures/
```

---

### Task 1: Scaffold, paths, status

**Files:**
- Create: `package.json`, `.gitignore`, `tools/lib/paths.mjs`, `tools/status.mjs`, `tests/status.test.mjs`

**Interfaces:**
- Produces:
  - `paths.mjs`: `ROOT: string`, `projectDir(id): string`, `readJson(file): any`, `writeJsonAtomic(file, data): void`, `cliMain(fn)` (wraps a CLI: prints result JSON, catches errors → `{ok:false,error}` + exit 1).
  - `STAGES = ['topic','script','factcheck','music','narration','visuals','edit','review','upload']` (exported from `status.mjs`).
  - `initStatus(projectId, {runId, topic}) → Status`, `setStage(projectId, stage, state, note?) → Status`, `setProjectState(projectId, state, note?)`, `readStatus(projectId)`.
  - Status shape: `{project_id, run_id, topic, project_state: 'running'|'awaiting_approval'|'uploading'|'uploaded'|'upload_failed'|'discarded'|'failed', stages: {<stage>: {state: 'waiting'|'working'|'done'|'rejected'|'failed'|'discarded', started_at, ended_at, rework_count, note}}, log: [{at, stage, state, note}]}`.
  - CLI: `status.mjs init <id> --run <runId> --topic "<t>"`, `set <id> <stage> <state> [--note ".."]`, `project <id> <state> [--note]`, `get <id>`.

- [ ] **Step 1:** `package.json` (`"type":"module"`, scripts: `test: node --test tests/`, `dashboard: node dashboard/server.mjs`, `auth:youtube: node tools/auth-youtube.mjs`), `.gitignore` per Global Constraints plus `node_modules/`.
- [ ] **Step 2: Write failing tests** in `tests/status.test.mjs` (temp `SHORTS_ROOT`):
  - `init` creates all 9 stages `waiting`, `project_state === 'running'`.
  - `setStage(id,'script','working')` sets `started_at`; then `'done'` sets `ended_at`.
  - `setStage(id,'script','rejected')` twice → `rework_count === 2`.
  - unknown stage `'foo'` throws; unknown state throws.
  - every set appends to `log`.
- [ ] **Step 3:** Run `npm test` → FAIL.
- [ ] **Step 4:** Implement `paths.mjs`, `status.mjs`.
- [ ] **Step 5:** `npm test` → PASS. Commit `feat: scaffold, paths and status tool`.

### Task 2: Schemas and validation

**Files:**
- Create: `company/schemas/{brief,script,factcheck,music,narration,visuals,review,metadata,catalog-recording}.json`, `video/src/scenes/types.json`, `tools/validate.mjs`, `tests/validate.test.mjs`, `tests/fixtures/sample-project/*` (valid artifacts for Bach minuet, reused by Tasks 8–12)

**Interfaces:**
- Consumes: `paths.mjs`.
- Produces:
  - `VISUAL_TYPES` = contents of `video/src/scenes/types.json`: `["kinetic-text","score-highlight","lyric-translation","timeline","composer-card","ai-image","comparison","dynamics-meter","quote"]`.
  - `validateArtifact(name, data, ctx?) → {ok: boolean, errors: string[]}`; names: `brief, script, script_final, factcheck, music, narration, visuals, review, metadata`. `ctx.brief` used for cross rules.
  - CLI: `validate.mjs <projectId> <name>` (reads `projects/<id>/<file>`; file map: brief→`01_brief.json`, script→`02_script.json`, factcheck→`03_factcheck.json`, script_final→`03_script_final.json`, music→`04_music.json`, narration→`05_narration.json`, visuals→`06_visuals.json`, review→`08_review.json`, metadata→`09_metadata.json`).
- Schema content: exactly spec §6.4 for script; brief adds `{lang, topic, piece{composer,title,catalog,vocal,vocal_reason}, angle, target_viewer, viewer_gain, hooks[3], target_seconds (15–60), audio_mode 'A'|'B', recording_id?, score_id?, attempts:[{piece, result, reason}]}`; factcheck `{claims:[{scene_id,text,kind,verdict:'확인'|'부분'|'거짓'|'확인불가',sources:[url],note}]}`; music `{mode, segments:[{scene_id, source_ref, file, start_sec, end_sec, role}], credits:[string], content_id_risk: string, auto_collected: boolean}`; narration `{lang, engine, scenes:[{id, file, duration_sec}]}`; visuals `{palette:{bg,fg,accent}, layout_variant, scenes:[{id, type, props, image_file?, score_svg?}], component_requests:[string]}`; review `{verdict:'pass'|'reject', return_to?: stage, reasons:[string], checks:{...booleans}}`; metadata `{title (≤60 chars), description, tags[], platforms:['youtube'], ai_image_notice: boolean}`.

- [ ] **Step 1: Failing tests:**
  - fixture `02_script.json` validates `ok`.
  - script with `visual.type: "explosion"` → error contains `explosion`.
  - brief/script with `piece.vocal: true, audio_mode: 'B'` → error contains `성악곡`.
  - music with `mode:'B'` and `ctx.brief.piece.vocal === true` → error.
  - brief with 2 hooks → error.
  - review `reject` without `return_to` → error.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement with ajv + cross rules. **Step 4:** PASS. **Step 5:** Commit `feat: artifact schemas and validator`.

### Task 3: Library catalog and Commons auto-collection

**Files:**
- Create: `tools/library.mjs`, `tools/collect-commons.mjs`, `assets/recordings/catalog.json` (`[]`), `assets/scores/catalog.json`, `assets/soundfonts/catalog.json` (`[]`), `tests/library.test.mjs`, `tests/commons.test.mjs`, `tests/fixtures/commons-response.json`

**Interfaces:**
- Produces:
  - Recording entry: `{id, composer, title, performer, source:'user'|'commons', page_url, license, license_url, credit_text, vocal, file (relative to ROOT), duration_sec, auto_collected, fetched_at?}`.
  - Score entry: `{id, composer, title, file, source_url, license, vocal}`.
  - `findRecordings({composer, title}) → Entry[]` (case/space‑insensitive substring on both), `addRecording(entry) → Entry` (dedupe by `page_url` or `file`), `findScores({composer,title})`.
  - CLI `library.mjs find --kind recording|score --composer X --title Y`.
  - `isAllowedLicense(shortName: string) → boolean`.
  - `searchCommons(query, {fetch}) → [{title, url, mime, page_url, license, license_url, artist, date, description}]` using `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrsearch=<query> filetype:audio&gsrlimit=20&prop=imageinfo&iiprop=url|mime|extmetadata` (license from `extmetadata.LicenseShortName.value`, strip HTML from artist/description).
  - CLI `collect-commons.mjs --composer X --title Y [--vocal true|false] [--max 3]` → `{ok, accepted:[Entry], rejected:[{title, reason}]}`; downloads to `assets/recordings/auto/`, measures duration with ffprobe, `credit_text` = `"<title> — <artist>, <license> (Wikimedia Commons: <page_url>)"`. Sends `User-Agent: shorts-company/0.1` (generic, no personal info).

- [ ] **Step 1: Failing tests:**
  - `isAllowedLicense`: `"Public domain"`→true, `"CC0"`→true, `"CC BY 4.0"`→true, `"CC BY 2.0"`→true, `"CC BY-SA 4.0"`→false, `"CC BY-NC 3.0"`→false, `"CC BY-ND 4.0"`→false, `""`→false.
  - `searchCommons` with injected `fetch` returning fixture → parsed list; items with disallowed license appear with `license` preserved (filtering happens in CLI).
  - `addRecording` twice with same `page_url` → catalog length 1.
  - `findRecordings({composer:'mozart', title:'lacrimosa'})` matches `"Wolfgang Amadeus Mozart"/"Requiem – Lacrimosa"`.
- [ ] **Step 2–4:** FAIL → implement → PASS. Note: live Commons is blocked in the cloud container; do not test live.
- [ ] **Step 5:** Commit `feat: catalogs and Commons auto-collection`.

### Task 4: Audio cut

**Files:** Create `tools/audio-cut.mjs`, `tests/audio-cut.test.mjs`

**Interfaces:**
- Produces: `probeDuration(file) → number` (ffprobe), `cutAudio(input, output, {start, end, fade=0.3}) → {out, duration_sec}` (wav 44.1 kHz stereo, afade in/out). CLI `audio-cut.mjs <in> <out> --start S --end E [--fade F]`.

- [ ] **Step 1: Failing tests** (generate a 5 s sine via `ffmpeg -f lavfi -i sine=f=440:d=5`):
  - cut 1→3 → `duration_sec` within 2 ± 0.05.
  - `end` 8 on 5 s file → throws with message containing `녹음 길이`.
  - `start >= end` → throws.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: audio cut tool`.

### Task 5: Score render and synth

**Files:** Create `assets/scores/samples/bach-minuet-g.musicxml` (Minuet in G, BWV Anh. 114, first 8 measures, 3/4, treble + bass, tempo ♩=120, hand‑written transcription), add its entry to `assets/scores/catalog.json` (`license: "Public domain (composition); transcription by project"`, `vocal:false`), `tools/score-render.mjs`, `tools/synth.mjs`, `tests/score.test.mjs`

**Interfaces:**
- Produces:
  - `renderScore(musicxmlPath, {measures:'1-4', outDir}) → {svg, midi, timemap, measures:[{n, start_sec, end_sec}]}` — verovio toolkit: `loadData`, `select({measureRange})`, `setOptions({pageWidth:2100, adjustPageHeight:true, svgViewBox:true})`, `renderToSVG(1)`, `renderToMIDI()` (base64 → `.mid`), `renderToTimemap()` reduced to measure start/end seconds. Files: `score.svg`, `score.mid`, `timemap.json` in `outDir`.
  - `synthesize(midiPath, outWav) → {out, duration_sec, engine:'fluidsynth'|'builtin'}` — use fluidsynth when on PATH and `assets/soundfonts/catalog.json` has an entry; else builtin: `@tonejs/midi` notes → additive sine (fundamental + 2 harmonics at 0.5/0.25), ADSR (a 0.01, d 0.1, s 0.7, r 0.15 s), 44.1 kHz mono 16‑bit, peak‑normalize to −1 dBFS.
  - CLIs: `score-render.mjs <xml> --measures 1-4 --out-dir <dir>`, `synth.mjs <mid> <out.wav>`.

- [ ] **Step 1: Failing tests:**
  - render measures `1-4` → `measures.length === 4`, start times strictly increasing, first `start_sec === 0`, `svg` file contains `<svg`.
  - at ♩=120 in 3/4, measure 2 `start_sec` ≈ 1.5 ± 0.05.
  - synth of that MIDI → `engine === 'builtin'` (container has no fluidsynth), `duration_sec` within ±0.3 of `measures[3].end_sec`, wav not silent (peak > 0.1).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: score render and synth`.

### Task 6: TTS adapter

**Files:** Create `config/tts.json` (`{"engine":"mock","timeout_sec":120,"voices":{"ko":""},"speed":1.0,"sample_rate":44100}`), `tools/tts.mjs`, `tests/tts.test.mjs`

**Interfaces:**
- Produces:
  - `synthesizeSpeech(text, outFile, config) → {file, duration_sec}`. `mock`: silent wav, `duration = max(1.0, chars × 0.18)` s (chars = text without spaces). `http`: POST JSON (`body` template with `{text}`, `{voice}` substituted) to `http.url`; `http.response`: `audio` (bytes; mp3 converted to wav via ffmpeg), `json-path` (`json_field` holds a file path), `json-base64` (`json_field` holds base64 audio). `command`: substitute `{textfile}`, `{outfile}`, `{voice}`; run via shell. Abort after `timeout_sec`.
  - CLI `tts.mjs <projectId>`: reads `03_script_final.json`, uses `scene.tts_text ?? scene.narration`, writes `05_narration/scene-XX.wav` (two‑digit id) and `05_narration.json` per Task 2 schema.

- [ ] **Step 1: Failing tests:**
  - mock with `"가나다라마바사아자차"` (10 chars) → `duration_sec` 1.8 ± 0.02.
  - http/audio against a local test server returning a 1 s wav → duration 1 ± 0.05.
  - http/json-base64 → same.
  - command engine using `node -e` script that copies a fixture wav to `{outfile}` → file exists.
  - http server that never responds with `timeout_sec: 1` → rejects within 3 s, error mentions `시간 초과`.
  - HTTP 500 → rejects, error includes `500`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: pluggable TTS adapter`.

### Task 7: Image generation (mock | codex)

**Files:** Create `config/imagegen.json` (`{"engine":"mock","codex_bin":"codex","timeout_sec":300}`), `tools/imagegen.mjs`, `tests/imagegen.test.mjs`, `tests/fixtures/fake-codex.mjs`

**Interfaces:**
- Produces:
  - `generateImage(prompt, outFile, config) → {file, engine}`. `mock`: ffmpeg `color=c=0x444444:s=1080x1920` single PNG frame. `codex`: create temp dir, run `<codex_bin> exec --skip-git-repo-check -C <tmp> "<instruction>"` where instruction (Korean‑agnostic, English) = `Use your built-in image generation tool to create exactly one image. Vertical 1080x1920. Save it as out.png in the current directory. Do not create other files. Prompt: <prompt>`; after exit, take `out.png` or else the newest `*.png` in tmp; none → throw `이미지가 생성되지 않음`. Timeout per config.
  - CLI `imagegen.mjs <projectId>`: for each `06_visuals.json` scene with `type === 'ai-image'`, generate from `props.prompt` to `06_images/scene-XX.png` and set `image_file` on that scene.
- Note in code comment: codex headless imagegen is verified only from community READMEs; first PC run must confirm.

- [ ] **Step 1: Failing tests:**
  - mock → PNG exists, ffprobe reports 1080×1920.
  - codex engine with `codex_bin` = `node tests/fixtures/fake-codex.mjs` (writes a PNG into `-C` dir) → file copied to `outFile`.
  - fake codex writing nothing → throws `이미지가 생성되지 않음`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: codex/mock image generation`.

### Task 8: Edit timeline builder

**Files:** Create `tools/edit.mjs`, `tests/edit.test.mjs`

**Interfaces:**
- Consumes: Task 2 artifact shapes.
- Produces:
  - `buildEditSpec({script, visuals, narration, music, fps=30}) → EditSpec`:
    `{fps, width:1080, height:1920, palette, layout_variant, scenes:[{id, start_frame, duration_frames, type, props, image_file?, score_svg?, caption, narration_src|null}], music:[{src, start_frame, duration_frames, volume}], total_frames}`.
  - Scene seconds = `max(narration duration, showcase music duration) + 0.3`; `duration_frames = ceil(sec × fps)`. `caption` = `script.scenes[i].narration` (the spoken sentence; `on_screen_text` stays inside the scene props). Music volume `1.0` for `showcase`, `0.25` for `bed`.
  - CLI `edit.mjs <projectId>` → writes `07_edit.json`.

- [ ] **Step 1: Failing tests:** narration 1.8 s and 2.0 s, no music → frames `63`, `69`; starts `0`, `63`; `total_frames 132`. Scene with showcase music 4.0 s and narration 1.0 s → `ceil(4.3×30)=129`. `bed` segment → `volume 0.25`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: edit timeline builder`.

### Task 9: Remotion video project and render

**Files:** Create `video/src/{index.ts,Root.tsx,Short.tsx,Caption.tsx,fit.ts}`, `video/src/scenes/{KineticText,ScoreHighlight,LyricTranslation,Timeline,ComposerCard,AiImage,Comparison,DynamicsMeter,Quote}.tsx`, `video/src/scenes/index.ts` (type → component map), `tools/render.mjs`, `tests/fit.test.mjs`, `tests/render.test.mjs`

**Interfaces:**
- Consumes: `EditSpec` (Task 8), `VISUAL_TYPES` (Task 2).
- Produces:
  - Composition id `Short`, 1080×1920, 30 fps, `calculateMetadata` sets `durationInFrames = props.total_frames`.
  - Scene props (all also receive `palette`, `durationInFrames`):
    | type | props |
    |---|---|
    | kinetic-text | `{lines: string[]}` |
    | score-highlight | `{score_svg, measures:[{n,start_sec,end_sec}], highlight:[n]}` |
    | lyric-translation | `{original: string[], translation: string[], language}` |
    | timeline | `{events:[{year, label}]}` |
    | composer-card | `{name, years, subtitle, image_file?}` |
    | ai-image | `{image_file, caption?}` (slow Ken Burns zoom 1.0→1.08) |
    | comparison | `{left:{label,value}, right:{label,value}}` |
    | dynamics-meter | `{from:'p'|'pp'|..., to:'f'|'ff'|..., label}` |
    | quote | `{text, source}` |
  - `fitFontSize(text, {maxWidth, maxLines, base, min}) → number` in `fit.ts` (character‑width estimate: CJK 1.0em, Latin 0.55em); used by every text element.
  - Font: `@fontsource/noto-sans-kr` (weights 400/700).
  - Assets resolved with `staticFile()`; `render.mjs` bundles with `publicDir = projects/<id>`.
  - `render.mjs <projectId>` → `07_render/final.mp4` (h264) and `07_render/preview.jpg` (frame 15); returns `{out, preview, duration_sec, width, height}` via ffprobe.
- [ ] **Step 1: Failing tests:**
  - `fitFontSize('가'.repeat(40), {maxWidth:960, maxLines:2, base:72, min:36})` ≤ 48 and ≥ 36; short text returns `base`.
  - render of `tests/fixtures/sample-project` (copied to temp root, after running Tasks 5–8 tools on it) → ffprobe width 1080, height 1920, duration ≈ `total_frames/30 ± 0.1`. Mark this test `{timeout: 600000}`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement components (palette‑driven; `layout_variant` ∈ `A|B|C` changes text alignment/accent placement so videos don't look templated). Use `remotion-best-practices`/`remotion-captions` skills for idioms. **Step 4:** PASS (container: `SHORTS_BROWSER=/opt/pw-browsers/chromium`). Open `preview.jpg` and visually confirm no overflow. **Step 5:** Commit `feat: remotion scenes and render tool`.

### Task 10: Queue and history

**Files:** Create `tools/queue.mjs`, `tools/history.mjs`, `channel/history.json` (`{"videos":[],"discarded":[]}`), `tests/queue.test.mjs`

**Interfaces:**
- Produces:
  - `createRun(topicsString) → {run_id, topics:[{index, topic, state:'pending', project_id:null, note:''}]}` (split on `,` and newline, trim, drop empty); `nextTopic(runId) → topic|null`; `markTopic(runId, index, state, {projectId, note})`; states `pending|in_progress|done|skipped|failed`. File `queue/<runId>.json`; `run_id` format `YYYYMMDD-HHmm`.
  - `addVideo(projectId)` reads brief/metadata → `{project_id, composer, title, angle, hook, uploaded:false, added_at}`; `markUploaded(projectId, url)`; `addDiscarded({composer, title, reason})`; `isDiscarded({composer,title}) → boolean`.
  - CLIs: `queue.mjs create "<topics>" | next <runId> | mark <runId> <i> <state> [--project id] [--note ..]`; `history.mjs add <id> | discard --composer X --title Y --reason R | list`.
- [ ] **Step 1: Failing tests:** `"모차르트, 푸치니 토스카,\n베토벤 운명"` → 3 topics; `nextTopic` skips `done`/`skipped`; all done → `null`; `addDiscarded` then `isDiscarded` true (case‑insensitive).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: topic queue and channel history`.

### Task 11: YouTube upload and dashboard

**Files:** Create `config/upload.json` (`{"youtube":{"privacy":"private","category_id":"10"},"instagram":{"enabled":false}}`), `tools/upload-youtube.mjs`, `tools/auth-youtube.mjs`, `dashboard/server.mjs`, `dashboard/public/{index.html,app.js,style.css}`, `tests/upload.test.mjs`, `tests/dashboard.test.mjs`

**Interfaces:**
- Consumes: status (Task 1), history `markUploaded` (Task 10).
- Produces:
  - `buildYoutubeRequest(metadata, config) → {snippet:{title, description, tags, categoryId}, status:{privacyStatus, selfDeclaredMadeForKids:false}}`; description gets `\n\n#Shorts` appended if absent.
  - `upload-youtube.mjs <projectId>`: googleapis `youtube.videos.insert` with OAuth client `config/youtube-credentials.json` + token `config/youtube-token.json`; writes `09_upload.json {platform:'youtube', video_id, url:'https://youtube.com/shorts/<id>', privacy_status, uploaded_at, note}`; `note` = `"미검증 API 프로젝트는 비공개로 고정됩니다 — 유튜브 스튜디오에서 공개로 전환하세요"` when `privacy_status === 'private'`.
  - `auth-youtube.mjs`: loopback OAuth on `127.0.0.1:4301`, scope `https://www.googleapis.com/auth/youtube.upload`, saves token.
  - Dashboard (`SHORTS_ROOT`, port from `PORT` default 4300, host `127.0.0.1`):
    - `GET /api/runs`, `GET /api/projects` (id, topic, project_state, stage states), `GET /api/projects/:id` (status + artifact list + badges: `auto_collected`, `mock_engine`, `component_requests`, `content_id_risk`).
    - `GET /files/:id/*` serves inside `projects/:id` only (resolved path must start with project dir, else 403).
    - `GET /api/events` SSE; `fs.watch(projects, {recursive:true})` debounced 200 ms → `data: {"project_id": "..."}`.
    - `POST /api/projects/:id/approve` → 409 unless `project_state === 'awaiting_approval'` and `08_review.json.verdict === 'pass'`; sets `uploading` *before* spawning; writes `approval.json {approved_at}`; spawns `SHORTS_UPLOAD_CMD` (default `node tools/upload-youtube.mjs`) with project id; on exit 0 → `uploaded` + `history.markUploaded`; else `upload_failed` with stderr tail in note.
    - UI per spec §8 (Korean): run/queue bar, 9 stage cards, artifact viewer (script table, fact‑check verdicts with source links, music license + Content ID memo, audio/video players, images, score SVG), activity log with reject/discard reasons highlighted, approval button enabled only when allowed, badge "자동 수집 — 라이선스 확인 필요" with license links next to the button.
- [ ] **Step 1: Failing tests:**
  - `buildYoutubeRequest` → `categoryId '10'`, `privacyStatus 'private'`, description ends with `#Shorts`.
  - dashboard on random port with temp root: `/api/projects` lists fixture; `/files/<id>/../../package.json` → 403; approve on `running` project → 409; approve on `awaiting_approval` + pass with `SHORTS_UPLOAD_CMD="node -e process.exit(0)"` → 200, state becomes `uploaded`; second approve → 409 and the upload command ran once (count via a marker file).
- [ ] **Step 2–4:** FAIL → implement → PASS. Then start the dashboard, screenshot it with Playwright at 1280×900, and look at it.
- [ ] **Step 5:** Commit `feat: dashboard and youtube upload`.

### Task 12: The company — channel docs, 9 agents, /shorts skill, permissions

**Files:** Create `company/channel-guide.md`, `company/originality-checklist.md`, `.claude/agents/01-topic-planner.md` … `09-uploader.md`, `.claude/skills/shorts/SKILL.md`, `.claude/settings.json`, `README.md` (Korean: PC setup per spec §12), `tests/company.test.mjs`

**Interfaces:**
- Consumes: every tool CLI above (agents call them via Bash), schemas.
- Produces:
  - Agent frontmatter: `name` (`topic-planner, script-writer, fact-checker, music-selector, narrator, visual-designer, video-editor, qa-reviewer, uploader`), `description` (Korean, one line), `tools` (topic‑planner/fact‑checker/script-writer: `Read, Write, Bash, WebSearch, WebFetch`; others: `Read, Write, Bash`).
  - Each agent body (Korean): role, inputs (files), output file + schema name, exact tool commands, rules from spec §7 for that role, "시작 시 `status.mjs set <id> <stage> working`, 끝나면 `validate.mjs` 통과 후 `done`", failure rule ("도구 실패 시 failed + 오류 기록, 성공이라고 보고하지 말 것").
  - Role‑specific musts: topic‑planner runs §6.2 decision tree (user recordings → `collect-commons.mjs` → score → retry other piece ≤2 → report `skip`), checks `history.mjs`/`isDiscarded`; script‑writer fills `music` and `visual` for every scene, `claims` with `kind`; fact‑checker separates fact/interpretation, writes `03_script_final.json` with `tts_text`; music‑selector never uses B for vocal; visual‑designer never edits `video/`, uses `score-render.mjs`/`imagegen.mjs`, picks `layout_variant` different from the last 3 entries in history; video‑editor runs `edit.mjs` then `render.mjs`; qa‑reviewer applies spec §7.8 checklist and `originality-checklist.md`, outputs `return_to`; uploader writes metadata only and sets project `awaiting_approval`.
  - `/shorts` skill (`name: shorts`, Korean): parse topics → `queue.mjs create` → loop `nextTopic`: create project id `YYYYMMDD-HHmm-<slug>`, `status.mjs init`, dispatch agents 1→9 in order via the Agent tool with project id; handle topic‑planner `skip` (mark topic `skipped`, `history.mjs discard`, continue), review `reject` (rerun from `return_to`, max 2 per stage, then `failed`), any `failed` → mark topic failed and continue; at end print a Korean summary per topic and remind `npm run dashboard`.
  - `channel-guide.md`: identity (spec §1), target viewer (클래식 입문~중급 한국 시청자), tone (친근한 해설, 반말 금지, 과장 금지), length 30–60 s, hook rules, banned (출처 없는 단정, "역대 최고" 류 과장, 실존 인물 실사풍 이미지), credit rules.
  - `originality-checklist.md`: same piece+angle as history → reject; same hook pattern as any of last 5 → reject; same `layout_variant` as last 3 → reject; ≥2 scene types differ from previous video; script must contain at least one specific musical detail (마디/악상/가사 원문).
  - `.claude/settings.json` `permissions.allow`: `Bash(node tools/*)`, `WebSearch`, `WebFetch`, `Edit(projects/**)`, `Write(projects/**)`, `Edit(queue/**)`, `Write(queue/**)`.
- [ ] **Step 1: Failing tests** (`tests/company.test.mjs`): 9 agent files exist with frontmatter `name`/`description`/`tools`; each body mentions its output file (`01_brief.json` … `09_metadata.json`) and `validate.mjs`; music‑selector mentions `성악`; skill file has `name: shorts`; settings allow list equals the list above.
- [ ] **Step 2–4:** FAIL → write files → PASS. **Step 5:** Commit `feat: agents, shorts skill, channel rules`.

### Task 13: End-to-end verification

**Files:** Create `tests/e2e.test.mjs` (tool chain only), possibly fix bugs found.

- [ ] **Step 1:** `tests/e2e.test.mjs`: copy `tests/fixtures/sample-project` (brief/script_final/music with mode B on Bach minuet, visuals with `score-highlight`, `kinetic-text`, `ai-image`, `quote`) into a temp root → run CLIs in order: validate all → `score-render` → `synth` → `tts` (mock) → `imagegen` (mock) → `edit` → `render` → validate review/metadata fixtures → status `awaiting_approval`. Assert final.mp4 1080×1920 and every CLI printed `ok`.
- [ ] **Step 2:** Run `npm test` → all PASS.
- [ ] **Step 3:** Live agent run in this session: `/shorts 바흐 미뉴에트 G장조` with mock engines (Commons is blocked here → topic planner must fall back to the sample score; report this honestly). Start dashboard, screenshot the finished project, watch the final MP4's preview frame.
- [ ] **Step 4:** Record results (pass/fail per step, what was mocked or blocked) in `docs/superpowers/plans/2026-11-22-shorts-company-verification.md`. Commit and push `test: end-to-end verification`.
