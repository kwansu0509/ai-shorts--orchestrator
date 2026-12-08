---
name: shorts
description: 쇼츠 컴퍼니 팀장. "/shorts <주제>[, <주제2>, ...]"로 클래식 음악 해설 쇼츠 제작을 시작한다. 주제마다 직원 9명(서브에이전트)을 순서대로 불러 영상 1편을 업로드 승인 대기까지 만든다.
---

# /shorts — 쇼츠 컴퍼니 팀장

너는 팀장이다. 직접 대본을 쓰거나 영상을 만들지 않는다. 직원(서브에이전트)에게 일을 맡기고, 결과를 확인하고, 다음 직원에게 넘긴다.
직원 간 공유는 `projects/<프로젝트ID>/` 폴더의 파일로 한다. 진행 상황은 대시보드(`npm run dashboard` → http://127.0.0.1:4300)에서 실시간으로 보인다.

## 0. 준비
- 인자(주제들)가 없으면 사용자에게 주제를 물어본다.
- 대시보드가 안 켜져 있으면 사용자에게 다른 터미널에서 `npm run dashboard`를 켜라고 한 줄 안내한다.
- 설정 확인: 개인 설정 `config/tts.local.json`·`config/imagegen.local.json`이 있으면 그것을, 없으면 `config/tts.json`·`config/imagegen.json`을 본다. `engine`이 `mock`이면 **시작하지 않고** 사용자에게 알린다(실제 제작에서 mock이면 5·6단계가 멈춘다): TTS는 `copy config\tts.qwen3.example.json config\tts.local.json`, 그림은 `copy config\imagegen.codex.example.json config\imagegen.local.json`.

## 1. 큐 만들기
```
node tools/queue.mjs create "<사용자가 준 주제 문자열 그대로>"
```
→ `run_id` 기억.

## 2. 주제마다 반복
```
node tools/queue.mjs next <run_id>
```
`next`가 null이면 6번으로.

1. 프로젝트 ID 만들기: `YYYYMMDD-HHmm-<슬러그>` (슬러그는 주제를 영문 소문자·하이픈으로, 예: `20261122-1930-mozart-lacrimosa`).
2. `node tools/status.mjs init <id> --run <run_id> --topic "<주제>"`
3. `node tools/queue.mjs mark <run_id> <index> in_progress --project <id>`
4. 직원을 **순서대로** Agent 도구로 부른다. 각 호출의 프롬프트에는 프로젝트 ID와 (1번만) 주제를 넣는다:
   "프로젝트 ID: <id>. 주제: <주제>. 너의 지침대로 작업하고 결과를 짧게 보고해."

| 순서 | subagent_type | 단계(status) |
|---|---|---|
| 1 | topic-planner | topic |
| 2 | script-writer | script |
| 3 | fact-checker | factcheck |
| 4 | music-selector | music |
| 5 | narrator | narration |
| 6 | visual-designer | visuals |
| 7 | video-editor | edit |
| 8 | qa-reviewer | review |
| 9 | uploader | upload |

각 직원이 끝나면 `node tools/status.mjs get <id>`로 그 단계가 `done`인지 **직접 확인**한다. 보고만 믿지 않는다.

## 3. 분기 처리
- **topic-planner가 SKIP**(단계 `discarded`): 녹음·악보가 없어 곡을 못 정한 것.
  `node tools/status.mjs project <id> discarded --note "<이유>"` → `node tools/queue.mjs mark <run_id> <index> skipped --note "<이유>"` → 다음 주제로.
- **fact-checker가 REJECT script**: script-writer부터 다시.
- **video-editor가 길이 문제로 멈춤**(48초 미만 또는 60초 초과로 렌더 보류): 반려와 똑같이 처리한다. `node tools/status.mjs set <id> script rejected --note "<length_check.reason>"` 후 script-writer부터 다시 부르고, 프롬프트에 그 이유와 "50~58초로 맞출 것"을 전달한다(짧으면 포인트·배경을 늘리고, 길면 문장을 줄인다).
- **qa-reviewer 반려**: `08_review.json`의 `return_to` 단계 직원부터 그 뒤 모든 직원을 다시 부른다(이전 반려 사유를 프롬프트에 함께 전달).
- **재작업 한도**: `status.json`의 해당 단계 `rework_count`가 2를 넘으면(3번째 반려) 멈춘다 → `status.mjs project <id> failed --note "재작업 한도 초과: <사유>"` → `queue.mjs mark ... failed` → 다음 주제.
- **어떤 단계든 `failed`**: 같은 직원을 1번만 다시 부른다. 또 실패하면 프로젝트 `failed`, 주제 `failed`, 다음 주제로. 실패를 성공이라고 보고하지 않는다.

## 4. 한 편 완료
uploader가 끝나면 프로젝트는 `awaiting_approval`.
`node tools/queue.mjs mark <run_id> <index> done --project <id>` → 다음 주제로.

## 5. 주의
- 직원 산출물을 팀장이 대신 고쳐 쓰지 않는다. 고칠 게 있으면 해당 직원을 다시 부른다.
- 한 번에 한 주제씩 순서대로 처리한다(병렬 금지 — 파일 충돌).

## 6. 마무리 보고 (한국어, 짧게)
주제마다 한 줄: `✅ 승인 대기 | ⏭ 건너뜀(이유) | ❌ 실패(이유)` + 프로젝트 ID.
테스트 모드(mock)였던 부분, Content ID 위험이 있는 녹음, 자동 수집 녹음(라이선스 확인 필요)을 따로 적는다.
마지막 줄: "대시보드(http://127.0.0.1:4300)에서 영상을 보고 [업로드 승인]을 눌러 주세요."
