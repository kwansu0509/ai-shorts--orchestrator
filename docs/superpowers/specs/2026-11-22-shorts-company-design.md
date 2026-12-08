# 쇼츠 컴퍼니 — 설계 문서

작성일: 2026-11-22 · 상태: 승인됨(2026-11-22)

## 1. 의도와 이유

사용자가 주제(하나 또는 여러 개)를 던지면, Claude Code 안의 "직원"(서브에이전트) 9명이 정해진 순서로 일을 이어받아 **클래식 음악 해설·추천 한국어 쇼츠/릴스**를 완성한다. 사용자는 진행 상황을 대시보드로 보고, 마지막에 승인 버튼을 눌러 업로드한다.

**채널 정체성(사용자 결정)**: 클래식 음악을 분석·설명·추천한다. 예) "이 부분에 왜 크레센도가 들어갔나", "이 이탈리아어 가사는 무슨 뜻인가", "작곡가는 왜 이 곡을 썼고 어떤 삶을 살았나".

**목표는 수익화**(유튜브 파트너 프로그램 등). 성공 기준은 "영상이 만들어진다"가 아니라 "수익화에서 거절되지 않고, 저작권 신고에 걸리지 않는 영상이 만들어진다"이다.

## 2. 목표 / 비목표 / 반목표

**목표**
- `/shorts <주제>[, <주제2>, ...]` 한 번으로 주제 구체화 → 업로드 승인 대기까지 자동 진행(주제가 여러 개면 순서대로)
- 직원 간 작업 공유는 프로젝트 폴더의 파일로 한다(누가 무엇을 넘겼는지 사람이 읽을 수 있음)
- 대시보드에서 직원별 상태·산출물·반려/폐기 사유·미리보기 영상을 실시간 확인, 업로드 승인
- 대본에 장면별 비주얼(모션그래픽/악보/AI 이미지) 지시와 **사용할 음악 구간**이 포함됨
- 로컬 TTS, Codex 이미지 생성을 설정으로 연결(연결 전엔 mock으로 전 과정 테스트 가능)
- 나중에 중국어·일본어·영어 추가가 쉬운 구조(언어 코드를 처음부터 데이터에 둠)

**비목표(이번 범위 아님)**
- 중국어·일본어·영어 실제 지원
- 인스타 릴스 자동 업로드(1차는 파일·메타데이터 준비까지)
- 예약 실행/완전 무인 운영, 성과 분석

**반목표(기술적으로 돌아가도 실패로 보는 것)**
- 템플릿을 찍어낸 듯 반복되는 영상 → 유튜브 "진정성 없는 콘텐츠" 정책으로 수익화 거절 위험
- 출처 없는 사실, 또는 해석을 사실처럼 단정한 내용
- 라이선스 기록이 없는 녹음이 들어간 영상
- **성악곡을 합성 소리로 대체한 영상**(사용자 규칙: 성악곡은 실제 녹음만)
- 사람 승인 없이 업로드되는 것

## 3. 제약

- **실행 위치: 사용자 PC**(NVIDIA GPU 8GB+). Claude Code(구독)로 구동, 별도 Claude API 비용 없음.
- **TTS 미정**: 사용자가 나중에 연결. 그 전에는 `mock`.
- **이미지: Codex CLI 이미지 생성**(ChatGPT 구독 사용, OpenAI API 키 불필요). 커뮤니티 플러그인 대신 직접 만든 얇은 래퍼(`tools/imagegen.mjs`)가 `codex exec`를 호출. `codex exec`로 이미지 파일이 생성되는지는 커뮤니티 README로만 확인됨 [추정] → PC 연결 후 첫 시험 필요. 연결 전엔 `mock`(자리표시 이미지).
- **음원 저작권** [확인함]
  - 오래된 곡의 **작곡**은 퍼블릭 도메인이지만 **녹음**에는 별도 권리가 있다.
  - 퍼블릭 도메인/CC0 녹음도 유튜브 Content ID가 상업 음반으로 오인해 신고하는 사례가 있다.
- **Remotion 라이선스**: 개인·3인 이하 팀은 상업적 사용·자동화 포함 무료 [확인함]. 4인 이상은 회사 라이선스.
- **유튜브 업로드 API** [확인함]: 2020-07-28 이후 만든 미검증 API 프로젝트로 올린 영상은 **비공개 고정**, 공개하려면 Google API 감사 통과 필요. 기본 할당량 하루 videos.insert 약 100회.
- **인스타 릴스 API** [확인함]: 비즈니스/크리에이터 계정 + Meta 앱 필요. 로컬 파일 업로드(resumable upload) 가능, 24시간 100건 제한. → 2차.
- **유튜브 수익화 정책** [확인함]: 2025-07-15부터 "진정성 없는 콘텐츠" — 템플릿처럼 변화가 거의 없거나 대량 복제가 쉬운 콘텐츠는 수익화 불가.

## 4. 접근 방식 (Approaches)

### 4.1 시스템 구조

| 안 | 내용 | 장점 | 단점 | 결정 |
|---|---|---|---|---|
| **A** | Claude Code 서브에이전트 9명 + 오케스트레이터 스킬(`/shorts`) + 프로젝트 폴더로 공유 + 로컬 대시보드 | 구독만으로 동작, 직원별 프롬프트를 파일 단위로 수정 쉬움, 반려·재작업 판단이 유연 | Claude Code를 켜고 명령해야 시작 | **채택(사용자 선택)** |
| B | 고정 스크립트가 `claude -p`로 직원을 한 명씩 호출 | 순서 고정, 버튼으로 시작 | 재작업 로직 경직 | 보류 — 상태 파일 구조를 공유하므로 나중에 추가 가능 |
| C | Agent SDK/Claude API 독립 앱 | 완전 자동화 | API 비용 → "구독으로" 선택과 충돌 | 제외 |

### 4.2 음원

| 안 | 내용 | 결정 |
|---|---|---|
| A | 라이선스 확인된 PD/CC0 녹음 라이브러리에서 구간 추출 | 성악곡은 **A만** |
| B | PD 악보(MusicXML/MIDI)를 무료 사운드폰트로 합성 | 기악곡에서 A가 없거나 정밀한 마디 시연이 필요할 때 |
| **C** | A 우선, 기악곡만 B 폴백 | **채택(사용자 선택)** |

**녹음 확보(사용자 동의)**: 사용자가 넣은 녹음 → 없으면 **위키미디어 커먼즈 자동 수집** → 둘 다 없으면 다음 곡. Musopen(자동 다운로드 API 불확실 [모름])·인터넷 아카이브(라이선스 표기 제각각)는 1차 제외.

### 4.3 이미지

| 안 | 내용 | 결정 |
|---|---|---|
| 커뮤니티 플러그인 | 공개된 Codex 이미지 스킬 설치 | 제외 — 유지보수·동작 변경 위험 |
| **직접 래퍼** | `tools/imagegen.mjs`가 `codex exec` 호출 | **채택(사용자 동의)** |

## 5. 전체 구조

```
Kwansu/
├─ .claude/
│  ├─ settings.json           # 권한 허용 목록(§10)
│  ├─ agents/                 # 직원 9명
│  │  ├─ 01-topic-planner.md
│  │  ├─ 02-script-writer.md
│  │  ├─ 03-fact-checker.md
│  │  ├─ 04-music-selector.md
│  │  ├─ 05-narrator.md
│  │  ├─ 06-visual-designer.md
│  │  ├─ 07-video-editor.md
│  │  ├─ 08-qa-reviewer.md
│  │  └─ 09-uploader.md
│  └─ skills/shorts/SKILL.md  # /shorts — 팀장(오케스트레이터)
├─ company/
│  ├─ channel-guide.md        # 채널 정체성·톤·타깃·금지 표현·길이
│  ├─ originality-checklist.md
│  └─ schemas/                # 단계별 산출물 JSON 스키마
├─ config/
│  ├─ tts.json                # TTS 엔진 연결
│  ├─ imagegen.json           # mock | codex
│  └─ upload.json             # 플랫폼·공개범위 기본값
├─ assets/
│  ├─ recordings/             # 사용자가 넣는 PD/CC0 녹음 + catalog.json(라이선스)
│  ├─ scores/                 # PD 악보(MusicXML/MIDI) + catalog.json(출처)
│  └─ soundfonts/             # 무료 사운드폰트(라이선스 기록)
├─ tools/                     # 직원들이 Bash로 호출하는 Node 스크립트
│  ├─ library.mjs             # 녹음/악보 카탈로그 조회
│  ├─ collect-commons.mjs     # 위키미디어 커먼즈 녹음 자동 수집
│  ├─ tts.mjs  imagegen.mjs  synth.mjs  audio-cut.mjs  score-render.mjs
│  ├─ validate.mjs  status.mjs  render.mjs  upload-youtube.mjs
├─ video/                     # Remotion 프로젝트(장면 컴포넌트 라이브러리)
├─ dashboard/                 # 로컬 웹 대시보드
├─ channel/history.json       # 검수 통과한 모든 영상 요약
├─ queue/                     # 주제 큐(run 단위)
└─ projects/<영상ID>/          # 영상 1편의 작업 공간 (git 제외)
```

**기술 선택(내 결정)**: 전부 Node.js(LTS) + ESM. Remotion이 Node 기반이라 영상·도구·대시보드를 한 언어로 맞춘다. 악보 렌더는 Verovio(MusicXML → SVG, 마디·음표 위치 정보 제공), 합성은 FluidSynth 계열(설치 불가 시 JS 대안은 빌더 판단), 오디오 자르기·측정은 Remotion에 포함된 ffmpeg/ffprobe 또는 시스템 ffmpeg.

## 6. 작업 흐름과 공유 방식

### 6.1 실행 단위: 런(run)과 주제 큐
- `/shorts 모차르트, 푸치니 토스카, 베토벤 운명` → `queue/<runID>.json`에 주제 3개 저장 → 순서대로 1편씩 제작.
- 주제 1개만 주면 큐 길이 1.

### 6.2 성악곡/녹음 확인과 자동 넘김 (사용자 규칙)
녹음 존재 여부는 **1단계(주제 구체화)에서** 확인한다(대본·팩트체크 작업이 버려지지 않게).

```
주제 → 주제 담당이 곡 후보 선정
  ├ 성악곡?  ── 사용자 녹음 있음 → 진행(음원 A)
  │           ├ 없음 → 커먼즈 자동 수집 성공 → 진행(음원 A, '자동 수집' 표시)
  │           └ 둘 다 없음 → 이 곡 "폐기(녹음 없음)" 기록
  │                     → 같은 주제에서 다른 곡 재시도(최대 2회)
  │                     → 그래도 없으면 이 주제 건너뜀 → 큐의 다음 주제
  │                     → 큐가 비면 런 종료, 대시보드에 사유 표시
  └ 기악곡?  ── 사용자 녹음 또는 자동 수집 → 음원 A / 없음 → 악보 있음 → 음원 B
                                            └ 악보도 없음 → 위와 같은 재시도·넘김
```
"성악곡" 판정: 사람 목소리가 선율의 주체인 곡(아리아, 가곡, 합창, 미사·오라토리오의 성악 부분 등). 판정 결과와 이유를 `01_brief.json`에 기록.

### 6.3 프로젝트 폴더 = 공유 책상
영상ID: `YYYYMMDD-HHMM-<슬러그>`.

| 순서 | 직원 | 읽는 것 | 쓰는 것 |
|---|---|---|---|
| 1 | 주제 구체화 | 주제, channel-guide, history, 라이브러리 카탈로그 | `01_brief.json` (곡·각도·성악 여부·음원 방식 A/B·사용 녹음/악보 ID) |
| 2 | 대본 초안 | brief, 악보(있으면) | `02_script.json` |
| 3 | 사실 확인 | script | `03_factcheck.json`, `03_script_final.json` |
| 4 | 음원 선택 | script_final, 라이브러리 | `04_music.json`, `04_audio/*.wav` (구간 추출 또는 합성) |
| 5 | 내레이션 | script_final, config/tts.json | `05_narration/scene-XX.wav`, `05_narration.json` |
| 6 | 이미지·애니메이션 | script_final, narration, music | `06_visuals.json`, `06_images/*.png`, `06_scores/*.svg` |
| 7 | 영상 조립 | 4·5·6 산출물 | `07_render/final.mp4`, `preview.jpg`, `07_edit.json` |
| 8 | 검수 | 전부 + history + checklist | `08_review.json` |
| 9 | 업로드 담당 | review(통과) | `09_metadata.json` → 상태 `awaiting_approval` |

`status.json`: 단계별 `waiting|working|done|rejected|failed|discarded`, 시각, 재작업 횟수, 한 줄 로그. 직원은 시작·끝에 `tools/status.mjs`로 갱신. 대시보드는 이 파일과 산출물만 읽는다.

### 6.4 핵심 산출물: 대본(`02_script.json`)
```json
{
  "lang": "ko",
  "piece": { "composer": "...", "title": "...", "catalog": "K.626 등", "vocal": false },
  "audio_mode": "A | B",
  "hook": "첫 2초 문장",
  "target_seconds": 50,
  "scenes": [
    {
      "id": 1,
      "narration": "내레이션 문장",
      "on_screen_text": "화면 핵심 문구",
      "music": {
        "role": "showcase | bed | none",
        "source_ref": "녹음 ID 또는 악보 ID",
        "range": { "start_sec": 62.0, "end_sec": 70.5 },
        "measures": "23-30 (악보 기준, 알 때만)",
        "under_narration": false
      },
      "visual": {
        "type": "kinetic-text | score-highlight | lyric-translation | timeline | composer-card | ai-image | comparison | dynamics-meter | quote",
        "description": "무엇을 어떻게 보여줄지",
        "image_prompt": "ai-image일 때만: 일러스트풍 프롬프트",
        "motion": "등장/전환 방식"
      },
      "claims": [ { "text": "주장", "kind": "fact | interpretation" } ],
      "est_seconds": 5
    }
  ],
  "cta": "마무리 문장"
}
```
- `music.role`: `showcase`=내레이션 없이 음악만 들려주는 구간, `bed`=내레이션 밑에 깔림(덕킹).
- `visual.type`은 컴포넌트 라이브러리 목록과 일치해야 함(검증 스크립트 확인).

### 6.5 반려·재작업·폐기
- 사실 확인: 확인 불가 주장은 삭제/완화. 영상 전제가 거짓이면 2단계로 반려.
- 검수: 반려 시 `return_to`와 구체 사유. **같은 단계 반려 최대 2회**, 넘으면 `failed` → 큐의 다음 주제로.
- 도구 실패 시 `failed` + 오류 내용. 실패를 성공으로 보고하지 않는다.
- 폐기(`discarded`)·실패한 프로젝트도 폴더와 사유를 남긴다.


### 6.6 녹음 자동 수집 (위키미디어 커먼즈)
- `tools/collect-commons.mjs "<작곡가> <곡명>"` → Commons API(검색 + imageinfo/extmetadata)로 오디오 파일(ogg/oga/flac/wav/mp3) 검색.
- **허용 라이선스: Public domain, CC0, CC BY(버전 무관)만.** CC BY-SA, NC, ND, 라이선스 불명은 버림.
- 저장: `assets/recordings/auto/<파일>` + `catalog.json`에 `{ source: "commons", page_url, license, license_url, artist, recorded_year, credit_text, auto_collected: true, fetched_at }`.
- 곡 일치 판정은 주제 담당(Claude)이 파일 제목·설명으로 판단하고 근거를 기록. 애매하면 쓰지 않음.
- 품질: 너무 짧거나(대본 구간보다 짧음) 손상된 파일은 제외. 오래된 녹음의 잡음은 허용하되 `04_music.json`에 메모.
- 대시보드: 자동 수집 녹음은 **"자동 수집 — 라이선스 확인 필요"** 배지 + 라이선스 페이지 링크를 승인 버튼 옆에 표시.
- 남는 위험(문서화): 커먼즈 PD 표기는 주로 미국 기준이라 한국 기준과 다를 수 있음 [추정]; Content ID 오인 신고 가능.
- 네트워크: 사용자 PC에서는 제한 없음. 클라우드 검증 시 commons.wikimedia.org / upload.wikimedia.org 접근이 막히면 해당 테스트는 건너뛰고 그렇게 보고.

## 7. 직원별 명세

공통: 모든 직원은 `company/channel-guide.md`를 읽고, 산출물을 쓴 뒤 `tools/validate.mjs` 통과해야 `done`.

1. **주제 구체화** — 주제를 "곡 1개 + 각도 1개"로 좁힌다(예: "모차르트" → "레퀴엠 라크리모사: 8마디에서 멈춘 미완성"). 타깃 시청자, 시청자가 얻는 것, 훅 후보 3개, 길이(기본 30–60초). `history.json`과 같은 곡·같은 각도 회피. **§6.2 녹음/악보 확인 및 성악 판정** — 사용자 녹음이 없으면 `tools/collect-commons.mjs`로 자동 수집(§6.6). 웹검색 가능.
2. **대본 초안** — §6.4 스키마. 첫 2초 훅, 장면당 1메시지, 한국어 구어체. 장면마다 비주얼 지시 + 음악 구간 지정 필수. 가사 번역 장면은 원문(이탈리아어·독일어 등) + 한국어 번역 병기. 주장은 `fact`/`interpretation`으로 분리.
3. **사실 확인** — `claims`마다 웹검색. 출처 URL·판정(`확인|부분|거짓|확인불가`)·근거를 기록. `interpretation`은 출처(음악학 자료·작곡가 서한·악보 지시어 등)를 달거나 "~로 해석된다" 식으로 완화. 가사 번역은 원문 대조로 검증. 마디 번호·악상 기호는 악보 파일이 있으면 대조.
4. **음원 선택** — 모드 A: 카탈로그에서 녹음 선택(1단계에서 자동 수집된 녹음 포함; 1단계가 못 찾았으면 다시 수집하지 않음), 대본의 구간을 `tools/audio-cut.mjs`로 잘라 페이드 처리. 대본의 초 단위 구간이 음악적으로 어색하면(프레이즈 중간 절단) 조정하고 기록. 모드 B(기악만): `tools/synth.mjs`로 악보의 해당 마디를 합성. **성악곡에서 B 사용 금지**(검증 스크립트가 차단). 기록: 녹음/악보 출처·연주자·라이선스·필요한 크레딧 문구·Content ID 위험 메모.
5. **내레이션** — `tools/tts.mjs`로 장면별 wav, 실제 길이 측정. 숫자·외국어 고유명사는 `tts_text`로 한국어 읽기 정규화(예: "K.626" → "케이 육백이십육", "Lacrimosa" → "라크리모사"). `config/tts.json`:
   ```json
   { "engine": "mock | http | command",
     "http": { "url": "http://127.0.0.1:XXXX/tts", "body": { "text": "{text}" },
               "response": "audio | json-path | json-base64", "json_field": "..." },
     "command": { "cmd": "python my_tts.py --text {textfile} --out {outfile}" },
     "voices": { "ko": "..." }, "speed": 1.0, "sample_rate": 44100 }
   ```
6. **이미지·애니메이션** — 비주얼 지시를 컴포넌트+props로 확정. `score-highlight`는 `tools/score-render.mjs`(Verovio)로 해당 마디 SVG 생성, 음악 구간과 동기화해 현재 마디 강조. `ai-image`는 `tools/imagegen.mjs`로 생성(세로 1080×1920, **실존 인물은 실사풍 금지·일러스트풍**, 시대 고증 지시 포함). 생성 이미지 목록과 프롬프트를 기록. 같은 채널 안에서 팔레트·레이아웃 변형을 골라 반복 회피. **실행 중 `video/` 컴포넌트 추가·수정 금지** — 맞는 게 없으면 가장 가까운 type + `component_requests`에 기록.
7. **영상 조립** — 1080×1920, 30fps. 장면 + 내레이션 + 음악(showcase/bed, 덕킹) + 문장 단위 자막. `tools/render.mjs`로 렌더, 프리뷰 프레임 추출.
8. **검수** — 렌더 파일·길이(기본 ≤60초)·해상도, 내레이션-자막 일치, 사실 확인 반영, 녹음 라이선스 기록, 성악곡에 합성음 없음, AI 이미지가 사실 왜곡 없음·실사풍 실존 인물 없음, `originality-checklist.md`(과거 영상과 곡·훅·구성·비주얼 유사도), 채널 가이드 위반. 통과/반려.
9. **업로드 담당** — 제목(40자 내외)·설명(출처, 녹음 크레딧, "일부 이미지 AI 생성" 표기)·태그·`#Shorts`를 `09_metadata.json`에 작성 → `awaiting_approval` → **Claude 실행은 여기서 끝나고 큐의 다음 주제로.** [내 결정] 실제 업로드는 대시보드 서버가 승인 버튼으로 실행(`tools/upload-youtube.mjs`) → `09_upload.json`·`status.json` 갱신. 인스타는 1차에서 메타데이터·파일 위치만.

**`channel/history.json` [내 결정]**: 검수 통과한 모든 영상(업로드 여부 무관, `uploaded: true/false`). 폐기된 곡도 `discarded` 목록에 사유와 함께 남겨, 다음 런에서 같은 곡을 다시 시도하지 않게(라이브러리에 녹음이 추가되면 다시 시도 가능).

## 8. 대시보드

`npm run dashboard` → `http://127.0.0.1:4300` (로컬 전용)

```
┌ 쇼츠 컴퍼니 ──────────────────────────────────────────────┐
│ 런: 20261122-1930 (3개 중 2번째)  [큐: ✅모차르트 🔄푸치니 ⏳베토벤] │
│ 프로젝트: 푸치니 토스카 '별은 빛나건만'      상태: 검수 중    │
├───────────────────────────────────────────────────────────┤
│ ① 주제 ✅ ② 대본 ✅ ③ 팩트 ✅ ④ 음원 ✅ ⑤ 내레이션 ✅      │
│ ⑥ 비주얼 ✅ ⑦ 조립 ✅ ⑧ 검수 🔄 ⑨ 업로드 ⏸               │
├────────────────┬──────────────────────────────────────────┤
│ 직원 카드 클릭  │ 산출물: 대본 표 / 팩트 판정+출처 / 녹음    │
│                │ 라이선스+Content ID 메모 / 오디오 / 이미지 │
│                │ / 악보 / 영상 재생                         │
├────────────────┴──────────────────────────────────────────┤
│ 활동 로그 (반려·폐기 사유 강조)                              │
│ [업로드 승인]  (검수 통과 시에만)                             │
└───────────────────────────────────────────────────────────┘
```
- 실시간 갱신(SSE), 런·프로젝트 목록, 반려·폐기 이력, `component_requests`·mock 사용 경고 표시
- 승인 → `approval.json` → 서버가 업로드 실행 → 결과 기록. 미검증 API 프로젝트면 "비공개로 업로드됨, 스튜디오에서 공개 전환" 안내

## 9. 다국어 확장 대비
- 모든 산출물에 `lang`. 채널 가이드는 `channel-guide.<lang>.md`로 분리 가능하게.
- TTS `voices`를 언어별로. 나중에 "현지화 담당"을 3번과 4번 사이에 추가하는 구조(이번엔 만들지 않음).

## 10. 권한 설정(사용자 결정: 추천안)
`.claude/settings.json`에 미리 허용:
- `Bash(node tools/*)`, `Bash(npm run *)` 중 프로젝트 스크립트
- `WebSearch`, `WebFetch`
- `projects/**`, `queue/**`, `channel/history.json` 쓰기(Edit/Write)
그 외 Bash 명령·파일 쓰기는 매번 확인. `codex exec`는 `tools/imagegen.mjs` 안에서만 호출되므로 별도 허용 불필요.

## 11. 스킬 / 플러그인

| 구분 | 이름 | 용도 | 상태 |
|---|---|---|---|
| 필수 | Remotion 플러그인 | 영상 조립·자막 | Anthropic 디렉터리 → **PC의 Claude Code에 설치** |
| 필수(직접 제작) | `/shorts` 오케스트레이터 스킬 | 큐·순서 실행·반려/폐기 처리 | 이번에 만듦 |
| 필수(직접 제작) | 회사 규칙 문서 | 공통 기준 | 이번에 만듦 |
| 필수(직접 제작) | `tools/imagegen.mjs` | Codex 이미지 생성 | 이번에 만듦 |
| 내장 | WebSearch/WebFetch | 사실 확인·리서치 | 기본 |
| 선택 | Upload-Post(커뮤니티) | 인스타 등 업로드 대행 | 2차 대안 |
| 선택 | TubeAlfred YouTube(커뮤니티) | 경쟁 채널·키워드 리서치 | 나중에 |

## 12. 사용자가 해야 하는 준비(PC)
1. Node.js LTS, Claude Code + Remotion 플러그인
2. 저장소 클론 → `npm install`
3. 녹음: PD/CC0 녹음을 `assets/recordings/`에 넣고 `catalog.json` 작성(양식 제공: 곡·연주자·출처 URL·라이선스·성악 여부)
4. 악보: PD 악보를 `assets/scores/`에(출처 기록)
5. TTS 연결: `config/tts.json` (연결 전 mock)
6. Codex: `npm i -g @openai/codex` → `codex login` → `config/imagegen.json`을 `codex`로 (연결 전 mock)
7. 유튜브: Google Cloud 프로젝트 + YouTube Data API v3 + OAuth → `npm run auth:youtube`

## 13. 빌더에게 맡기는 것
- 장면 컴포넌트 구체 디자인과 팔레트 변형
- 대시보드 시각 디자인, 한국어 폰트 선택(무료 라이선스)
- 합성 도구의 구체 선택(FluidSynth 또는 JS 대안)과 무료 사운드폰트
- 유사도 점검 방식(1차는 Claude 판단 + history 요약 비교)
- 클라우드 컨테이너에서 TTS=mock, 이미지=mock, 업로드=건너뜀, 샘플 PD 악보(기악) 1개로 끝까지 한 편 실제 렌더해 검증
