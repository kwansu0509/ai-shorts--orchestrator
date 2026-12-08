// 쇼츠 컴퍼니 대시보드 (의존성 없음)
import { esc, link, encPath } from './util.js';
const STAGES = [
  ['topic', '주제 구체화', ['01_brief.json']], ['script', '대본 초안', ['02_script.json']],
  ['factcheck', '사실 확인', ['03_factcheck.json', '03_script_final.json']], ['music', '음원 선택', ['04_music.json']],
  ['narration', '내레이션', ['05_narration.json']], ['visuals', '이미지·애니메이션', ['06_visuals.json']],
  ['edit', '영상 조립', ['07_edit.json']], ['review', '검수', ['08_review.json']], ['upload', '업로드', ['09_metadata.json', '09_upload.json']],
];
const STATE_KO = { waiting: '대기', working: '작업 중', done: '완료', rejected: '반려', failed: '실패', discarded: '폐기',
  running: '제작 중', awaiting_approval: '승인 대기', uploading: '업로드 중', uploaded: '업로드 완료', upload_failed: '업로드 실패',
  pending: '대기', in_progress: '진행 중', skipped: '건너뜀' };
const ICON = { waiting: '⏳', working: '🔄', done: '✅', rejected: '↩️', failed: '❌', discarded: '🗑️' };

let current = null;
let view = 'project';
let selStage = null;
const $ = (s) => document.querySelector(s);
const api = (p) => fetch(p).then((r) => r.json());
const file = (name) => `/files/${encodeURIComponent(current)}/${encPath(name)}`;
const getJson = (name) => fetch(file(name)).then((r) => (r.ok ? r.json() : null));
const stateTag = (s) => `<span class="state st-${esc(s)}">${esc(STATE_KO[s] ?? s)}</span>`;
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');

async function loadSide() {
  const [projects, runs, history] = await Promise.all([api('/api/projects'), api('/api/runs'), api('/api/history')]);
  $('#projects').innerHTML = projects.map((p) => `<li data-id="${esc(p.project_id)}" class="${p.project_id === current ? 'active' : ''}">
    <div class="t">${esc(p.topic || p.project_id)}</div><div class="s">${stateTag(p.project_state)} ${esc(p.project_id)}</div></li>`).join('') || '<li class="s">아직 없음</li>';
  document.querySelectorAll('#projects li[data-id]').forEach((li) => (li.onclick = () => { current = li.dataset.id; selStage = null; setView('project'); loadSide(); }));
  const run = runs[0];
  $('#runbar').innerHTML = run ? `<span class="chip">런 ${esc(run.run_id)}</span>` + run.topics.map((t) =>
    `<span class="chip">${ICON[{ done: 'done', skipped: 'discarded', failed: 'failed', in_progress: 'working', pending: 'waiting' }[t.state]] ?? ''} ${esc(t.topic)}${t.note ? ` — ${esc(t.note)}` : ''}</span>`).join('') : '';
  $('#discarded').innerHTML = history.discarded.slice(-10).reverse().map((d) => `<li>${esc(d.composer)} · ${esc(d.title)}<br><small>${esc(d.reason)}</small></li>`).join('') || '<li>없음</li>';
}

function setView(v) {
  view = v;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  render();
}
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => setView(b.dataset.view)));

// 휴대폰 화면 크기 미리보기
// 고정 댓글: 유튜브 API로는 고정할 수 없어서, 복사해 붙여 넣고 직접 [고정]
const pinBox = (text) => (text ? `<div class="pin"><div class="s"><b>고정 댓글</b> — 업로드 후 유튜브에 붙여 넣고 [고정]을 누르세요</div>
  <div class="pin-row"><span class="pin-text">${esc(text)}</span><button class="copy" data-copy="${esc(text)}">복사</button></div></div>` : '');
function wireCopy() {
  document.querySelectorAll('button.copy').forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = '복사됨'; }
    catch { const t = document.createElement('textarea'); t.value = b.dataset.copy; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); b.textContent = '복사됨'; }
    setTimeout(() => (b.textContent = '복사'), 1500);
  }));
}
const phone = (src, poster) => `<div class="phone"><video controls playsinline preload="metadata" ${poster ? `poster="${esc(poster)}"` : ''} src="${esc(src)}"></video></div>`;

async function renderVideos() {
  const list = await api('/api/videos');
  $('#main').innerHTML = `<div class="head"><div><h1>완성 영상</h1><div class="s">최근에 렌더된 순서 · 휴대폰 화면 크기로 미리보기</div></div></div>
    ${list.length ? `<div class="gallery">${list.map((v) => `<div class="gcard">${phone(v.video, v.poster)}
      <div class="gtitle">${esc(v.title)}</div><div class="s">${stateTag(v.project_state)} ${esc(v.project_id)}</div>${pinBox(v.pinned_comment)}
      <button class="link" data-open="${esc(v.project_id)}">프로젝트 열기</button></div>`).join('')}</div>`
      : '<p class="empty">아직 완성된 영상이 없습니다.</p>'}`;
  document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { current = b.dataset.open; selStage = null; setView('project'); loadSide(); }));
  wireCopy();
}

// 성과: 유튜브 숫자(계속 시청 비율 = 유효 조회수 ÷ 조회수)와 템플릿별 평균
const pct = (x) => (x == null ? '-' : `${(x * 100).toFixed(1)}%`);
const num = (x) => (x == null ? '-' : Number(x).toLocaleString('ko-KR'));
const ratioClass = (x, s) => (x == null || !s ? '' : x >= s.target ? 'good' : x < s.baseline ? 'bad' : '');
async function renderMetrics(msg = '') {
  const m = await api('/api/metrics');
  const s = m.summary;
  const groups = s ? Object.entries(s.by_template) : [];
  const brief = (v) => `<li><b>${esc(v.video_title || v.title)}</b> — ${pct(v.stay_ratio)} · 조회 ${num(v.views)}${v.angle ? `<div class="s">각도: ${esc(v.angle)}</div>` : ''}</li>`;
  $('#main').innerHTML = `<div class="head"><div><h1>성과</h1>
      <div class="s">${m.fetched_at ? `받은 시각 ${esc(new Date(m.fetched_at).toLocaleString('ko-KR'))}` : '아직 받은 숫자가 없습니다'} · 계속 시청 비율 = 유효 조회수 ÷ 조회수 · 기준 27% · 목표 35%</div></div>
      <button id="mrefresh">성과 새로 받기</button></div>
    ${msg ? `<p class="warn">${esc(msg)}</p>` : ''}
    ${s ? `${s.caution ? `<p class="warn">${esc(s.caution)}</p>` : ''}
      ${m.engaged_views_available === false ? '<p class="warn">유튜브가 유효 조회수를 주지 않아 계속 시청 비율을 계산하지 못했습니다. 평균 시청 비율로 순위를 매겼습니다.</p>' : ''}
      <div class="mcards">${groups.map(([k, g]) => `<div class="mcard"><div class="s">템플릿 ${esc(k)} · ${g.n}편</div>
        <div class="big ${ratioClass(g.stay_ratio_avg, s)}">${pct(g.stay_ratio_avg)}</div><div class="s">평균 시청 ${g.avg_view_pct_avg ?? '-'}% · 평균 조회 ${num(g.views_avg)}</div></div>`).join('') || '<p class="empty">올린 지 48시간이 지난 영상이 아직 없습니다.</p>'}</div>
      <div class="mcols"><div><h3>잘된 영상</h3><ol>${s.top.map(brief).join('') || '<li class="s">없음</li>'}</ol></div>
        <div><h3>덜된 영상</h3><ol>${s.bottom.map(brief).join('') || '<li class="s">없음</li>'}</ol></div></div>
      <table><tr><th>영상</th><th>올린 날</th><th>템플릿</th><th>조회수</th><th>유효 조회수</th><th>계속 시청</th><th>평균 시청</th></tr>
      ${m.videos.map((v) => `<tr><td>${link(v.url, v.video_title)}${v.project_id ? '' : ' <span class="s">(이력에 없음)</span>'}${v.too_new ? ' <span class="s">(48시간 전)</span>' : ''}</td>
        <td>${esc(String(v.published_at ?? '').slice(0, 10))}</td><td>${esc(v.project_id ? (v.template_version ?? '이전') : '-')}</td>
        <td>${num(v.views)}</td><td>${num(v.engaged_views)}</td><td class="${ratioClass(v.stay_ratio, s)}">${pct(v.stay_ratio)}</td><td>${v.avg_view_pct == null ? '-' : `${Number(v.avg_view_pct).toFixed(1)}%`}</td></tr>`).join('')}</table>
      ${m.unmatched_history.length ? `<h3>채널 영상과 맞추지 못한 이력</h3><ul>${m.unmatched_history.map((u) => `<li>${esc(u.title)} — <span class="s">${esc(u.reason)}</span></li>`).join('')}</ul>` : ''}`
      : '<p class="empty">[성과 새로 받기]를 누르면 유튜브에서 영상별 숫자를 받아 옵니다. 처음이면 npm run auth:youtube 를 다시 실행해 읽기 권한을 추가해야 합니다.</p>'}`;
  $('#mrefresh').onclick = async () => {
    $('#mrefresh').disabled = true; $('#mrefresh').textContent = '받는 중…';
    const r = await fetch('/api/metrics/refresh', { method: 'POST', headers: { 'X-Shorts': '1' } }).then((x) => x.json()).catch((e) => ({ ok: false, error: String(e) }));
    renderMetrics(r.ok ? '' : r.error);
  };
}

// 다음 곡 후보: 경쟁 채널에서 잘 된 영상 제목에서 알아본 곡 중 아직 안 만든 것
async function renderTopics(msg = '') {
  const t = await api('/api/topic-suggestions');
  const ev = (e) => `<li>${link(e.url, e.title)} <span class="s">— ${esc(e.channel)} · 평소의 ${esc(e.multiple)}배 · 조회 ${num(e.views)}</span></li>`;
  const rec = (c) => (c.recordings_approved ? `<span class="badge b-info">사용 녹음 ${c.recordings_approved}</span>` : c.recordings_pending ? `<span class="badge b-warn">검토 대기 녹음 ${c.recordings_pending}</span>` : '<span class="badge">녹음 없음</span>');
  const act = (c) => (c.status === 'addable'
    ? `<button class="tadd" data-ko="${esc(c.ko)}">목록에 추가</button>`
    : c.recordings_approved ? '<span class="s">바로 만들 수 있습니다</span>'
    : `<code>${esc(c.command)}</code> <button class="copy" data-copy="${esc(c.command)}">복사</button>`);
  const card = (c) => `<div class="card topic"><div class="gtitle">${esc(c.ko)}${c.vocal ? ' <span class="s">(성악 — 실제 녹음만)</span>' : ''}</div>
    <div class="row">${c.best_multiple ? `<span class="badge b-info">최고 ${esc(c.best_multiple)}배</span>` : ''}${rec(c)}${c.discarded ? '<span class="badge b-warn">전에 폐기한 곡</span>' : ''}</div>
    ${c.evidence.length ? `<ul class="ev">${c.evidence.map(ev).join('')}</ul>` : ''}<div class="row">${act(c)}</div></div>`;
  $('#main').innerHTML = `<div class="head"><div><h1>다음 곡 후보</h1>
      <div class="s">${t.updated_at ? `조사한 날 ${esc(new Date(t.updated_at).toLocaleString('ko-KR'))} · 잘 된 영상 ${t.outliers_total}개` : '조사 결과 없음'} · 새로 조사: <code>node tools/niche-watch.mjs --refresh</code></div></div></div>
    <p class="warn">${esc(t.note)}</p>${msg ? `<p class="warn">${esc(msg)}</p>` : ''}
    <h3>아직 안 만든 곡</h3>
    ${t.candidates.length ? `<div class="libgrid">${t.candidates.map(card).join('')}</div>` : '<p class="empty">잘 된 영상에서 알아본 곡 중 아직 안 만든 곡이 없습니다.</p>'}
    ${t.wishlist_idle.length ? `<h3>곡 목록에 있지만 근거는 없는 곡</h3><div class="libgrid">${t.wishlist_idle.map(card).join('')}</div>` : ''}
    ${t.made.length ? `<h3>이미 만든 곡 (다른 채널에서도 잘 됨)</h3><ul>${t.made.map((c) => `<li><b>${esc(c.ko)}</b> <span class="s">최고 ${esc(c.best_multiple)}배</span></li>`).join('')}</ul>` : ''}
    ${t.blocked.length ? `<h3>저작권 때문에 못 쓰는 곡</h3><ul>${t.blocked.map((b) => `<li><b>${esc(b.ko)}</b> — <span class="s">${esc(b.reason)}</span></li>`).join('')}</ul>` : ''}
    ${t.unrecognized.length ? `<h3>곡을 알아보지 못한 제목</h3><div class="s">곡 이름이 보이면 아래에서 직접 추가할 수 있습니다.</div><ul class="ev">${t.unrecognized.map(ev).join('')}</ul>` : ''}
    <h3>직접 추가</h3>
    <div class="s">작곡가가 세상을 떠난 지 70년이 지난 곡만 넣으세요. 작곡가·곡 제목은 영어로(녹음을 영어 이름으로 찾습니다).</div>
    <div class="row tform"><input id="tko" placeholder="한글 이름 (예: 슈베르트 세레나데)"><input id="tcomposer" placeholder="작곡가 (예: Franz Schubert)"><input id="ttitle" placeholder="곡 제목 (예: Ständchen)">
      <label><input type="checkbox" id="tvocal"> 성악</label><button id="tmanual">추가</button></div>`;
  const add = async (body) => {
    const r = await fetch('/api/wishlist', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: JSON.stringify(body) }).then((x) => x.json()).catch((e) => ({ ok: false, error: String(e) }));
    renderTopics(r.ok ? `추가했습니다: ${r.added.ko} — 이제 ${r.next} 로 녹음을 받으세요. ${r.note ?? ''}` : r.error);
  };
  document.querySelectorAll('button.tadd').forEach((b) => (b.onclick = () => { b.disabled = true; add({ ko: b.dataset.ko }); }));
  $('#tmanual').onclick = () => add({ ko: $('#tko').value, composer: $('#tcomposer').value, title: $('#ttitle').value, vocal: $('#tvocal').checked });
  wireCopy();
}

const REVIEW_KO = { pending: '검토 대기', approved: '사용', rejected: '제외' };
const fmtSec = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '-');

async function renderLibrary() {
  const lib = await api('/api/library');
  const order = { pending: 0, approved: 1, rejected: 2 };
  const recs = lib.recordings.slice().sort((a, b) => order[a.review] - order[b.review] || String(a.composer).localeCompare(String(b.composer)));
  $('#main').innerHTML = `<div class="head"><div><h1>음원 라이브러리</h1>
    <div class="s">들어 보고 <b>[사용]</b>을 누른 녹음만 영상에 쓰입니다. 곡이 맞는지(악장·부분), 잡음이 심하지 않은지 확인하세요.
    새 녹음 받기: <code>node tools/library-fill.mjs</code></div></div>
    <div><span class="badge b-warn">검토 대기 ${lib.counts.pending ?? 0}</span><span class="badge b-info">사용 ${lib.counts.approved ?? 0}</span><span class="badge">제외 ${lib.counts.rejected ?? 0}</span></div></div>
    ${recs.length ? `<div class="libgrid">${recs.map((r) => `<div class="card lib ${esc(r.review)}">
      <div class="gtitle">${esc(r.composer)} — ${esc(r.title)}</div>
      <div class="s">${fmtSec(r.duration_sec)} · ${esc(r.license)} · ${link(r.page_url, '출처')}</div>
      ${r.description ? `<div class="s desc">커먼즈 설명: ${esc(r.description)}</div>` : ''}
      <div class="row perf"><label>연주자</label><input class="pf" data-id="${esc(r.id)}" value="${esc(r.performer)}">
        <button class="pfs" data-id="${esc(r.id)}">저장</button></div>
      ${r.performer === '미상' || !r.performer ? '<div class="s warn">연주자 확인 필요 — 커먼즈 설명이나 출처 링크를 보고 이름을 넣어 주세요. 설명란 출처에 들어갑니다.</div>' : ''}
      <div class="s credit">출처 문구: ${esc(r.credit_text)}</div>
      ${r.url ? `<audio controls preload="none" src="${esc(r.url)}"></audio>` : ''}
      <div class="row"><span class="state st-${r.review === 'approved' ? 'done' : r.review === 'rejected' ? 'failed' : 'rejected'}">${REVIEW_KO[r.review]}</span>
        <button class="rv ok" data-id="${esc(r.id)}" data-d="approved">사용</button>
        <button class="rv no" data-id="${esc(r.id)}" data-d="rejected">제외</button></div></div>`).join('')}</div>`
      : '<p class="empty">아직 녹음이 없습니다. PC에서 <code>node tools/library-fill.mjs</code> 를 실행하세요.</p>'}`;
  document.querySelectorAll('button.rv').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    await fetch(`/api/library/${encodeURIComponent(b.dataset.id)}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: JSON.stringify({ decision: b.dataset.d }) });
    renderLibrary();
  }));
  document.querySelectorAll('button.pfs').forEach((b) => (b.onclick = async () => {
    const input = [...document.querySelectorAll('input.pf')].find((i) => i.dataset.id === b.dataset.id);
    b.disabled = true;
    const r = await fetch(`/api/library/${encodeURIComponent(b.dataset.id)}/performer`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: JSON.stringify({ performer: input.value }) });
    if (!r.ok) alert((await r.json()).error ?? '저장 실패');
    renderLibrary();
  }));
}

async function renderCharacters() {
  const m = await api('/api/character-candidates');
  $('#main').innerHTML = `<div class="head"><div><h1>캐릭터 후보</h1>
    <div class="s">PC에서 <code>node tools/character-candidates.mjs</code> 를 실행하면 Codex가 후보를 그려 여기에 나타납니다.${m.engine ? ` (엔진: ${esc(m.engine)})` : ''}</div></div></div>
    ${m.candidates.length ? `<div class="gallery">${m.candidates.map((c) => `<div class="gcard">
      ${c.url ? `<img class="cimg" src="${esc(c.url)}" alt="${esc(c.name)}">` : `<div class="cimg empty">생성 실패<br><small>${esc(c.error ?? '')}</small></div>`}
      <div class="gtitle">${esc(c.name)}</div><div class="s">${esc(c.concept ?? '')}</div></div>`).join('')}</div>
      <p class="s">마음에 드는 후보 이름을 Claude에게 알려 주시면 그 캐릭터로 포즈 세트를 만듭니다.</p>`
      : '<p class="empty">아직 후보가 없습니다.</p>'}`;
}

async function render() {
  if (view === 'videos') return renderVideos();
  if (view === 'metrics') return renderMetrics();
  if (view === 'characters') return renderCharacters();
  if (view === 'topics') return renderTopics();
  if (view === 'library') return renderLibrary();
  if (!current) return;
  const d = await api(`/api/projects/${encodeURIComponent(current)}`);
  const s = d.status;
  const b = d.badges;
  const badges = [
    b.auto_collected ? '<span class="badge b-warn">자동 수집 녹음 — 라이선스 확인 필요</span>' : '',
    b.mock_tts ? '<span class="badge b-info">TTS 테스트 모드(무음)</span>' : '',
    b.mock_images ? '<span class="badge b-info">이미지 테스트 모드(회색)</span>' : '',
    ...b.component_requests.map((c) => `<span class="badge b-warn">컴포넌트 요청: ${esc(c)}</span>`),
  ].join('');
  const licenses = b.licenses.map((l) => `<li>${esc(l.license)} — ${link(l.page_url, '라이선스 페이지')}</li>`).join('');
  $('#main').innerHTML = `
    <div class="head"><div><h1>${esc(s.topic)}</h1><div class="s">${esc(s.project_id)} · 런 ${esc(s.run_id ?? '-')}</div></div>${stateTag(s.project_state)}</div>
    <div class="stages">${STAGES.map(([k, name], i) => {
      const st = s.stages[k];
      return `<button class="stage ${selStage === k ? 'sel' : ''}" data-k="${k}"><div class="n">${i + 1}</div><div class="name">${name}</div>${stateTag(st.state)}
        ${st.rework_count ? `<div class="rw">재작업 ${st.rework_count}회</div>` : ''}</button>`;
    }).join('')}</div>
    <div class="grid2">
      <div id="detail"></div>
      <div>
        ${d.video ? `<div class="card"><h3>미리보기</h3>${phone(d.video, d.video.replace('final.mp4', 'preview.jpg'))}</div>` : ''}
        <div class="card"><h3>업로드 승인</h3>${badges}
          ${b.content_id_risk ? `<p class="s">Content ID 위험: ${esc(b.content_id_risk)}</p>` : ''}
          ${licenses ? `<ul>${licenses}</ul>` : ''}
          <button class="approve" id="approve" ${d.can_approve ? '' : 'disabled'}>${s.project_state === 'uploaded' ? '업로드 완료' : '검수 통과 영상 업로드 승인'}</button>
          <p class="s" id="approveMsg"></p>
          ${d.can_discard ? '<button class="discard" id="discard">폐기 (올리지 않기)</button>' : ''}</div>
        <div class="card"><h3>활동 로그</h3><ul class="log">${s.log.slice().reverse().map((l) =>
          `<li><span class="time">${time(l.at)}</span>${esc(l.stage === 'project' ? '프로젝트' : STAGES.find((x) => x[0] === l.stage)?.[1] ?? l.stage)} → ${STATE_KO[l.state] ?? l.state}
          ${l.note ? `<div class="${['rejected', 'failed', 'discarded', 'upload_failed'].includes(l.state) ? 'hl' : ''}">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul></div>
      </div>
    </div>`;
  document.querySelectorAll('.stage').forEach((el) => (el.onclick = () => { selStage = el.dataset.k; render(); }));
  $('#approve').onclick = async () => {
    if (!confirm('이 영상을 업로드할까요? (기본 공개 범위: 비공개)')) return;
    const r = await fetch(`/api/projects/${encodeURIComponent(current)}/approve`, { method: 'POST', headers: { 'X-Shorts': '1' } }).then((x) => x.json());
    $('#approveMsg').textContent = r.ok ? '업로드를 시작했습니다…' : r.error;
  };
  if ($('#discard')) $('#discard').onclick = async () => {
    const reason = prompt('이 영상을 폐기할까요? 올라가지 않고, 채널 이력에서도 빠집니다.\n폐기 이유(선택):', '');
    if (reason === null) return;
    const r = await fetch(`/api/projects/${encodeURIComponent(current)}/discard`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: JSON.stringify({ reason }) }).then((x) => x.json());
    $('#approveMsg').textContent = r.ok ? '폐기했습니다.' : r.error;
    if (r.ok) { loadSide(); render(); }
  };
  const stage = selStage ?? [...STAGES].reverse().find(([k]) => s.stages[k].state !== 'waiting')?.[0] ?? 'topic';
  $('#detail').innerHTML = `<div class="card"><h3>${STAGES.find((x) => x[0] === stage)[1]} 결과물</h3><div id="view">불러오는 중…</div></div>`;
  $('#view').innerHTML = await viewStage(stage, d.artifacts);
  wireCopy();
}

async function viewStage(stage, artifacts) {
  const has = (f) => artifacts.includes(f);
  const media = (prefix, tag) => artifacts.filter((f) => f.startsWith(prefix)).map((f) => tag(f)).join('');
  if (stage === 'topic' && has('01_brief.json')) {
    const b = await getJson('01_brief.json');
    return `<dl class="kv"><dt>곡</dt><dd>${esc(b.piece.composer)} — ${esc(b.piece.title)} ${esc(b.piece.catalog ?? '')}</dd>
      <dt>성악 여부</dt><dd>${b.piece.vocal ? '성악곡' : '기악곡'} (${esc(b.piece.vocal_reason)})</dd><dt>각도</dt><dd>${esc(b.angle)}</dd>
      <dt>타깃</dt><dd>${esc(b.target_viewer)}</dd><dt>훅 후보</dt><dd>${b.hooks.map(esc).join('<br>')}</dd>
      <dt>음원 방식</dt><dd>${b.audio_mode === 'A' ? 'A: 실제 녹음' : 'B: 악보 합성'}</dd>
      <dt>시도 기록</dt><dd>${b.attempts.map((a) => `${esc(a.piece)} — ${esc(a.result)} (${esc(a.reason)})`).join('<br>')}</dd></dl>`;
  }
  if ((stage === 'script' || stage === 'factcheck') && (has('02_script.json') || has('03_script_final.json'))) {
    const sc = await getJson(stage === 'factcheck' && has('03_script_final.json') ? '03_script_final.json' : '02_script.json');
    let html = `<p><b>훅:</b> ${esc(sc.hook)} · 목표 ${sc.target_seconds}초</p><table><tr><th>#</th><th>내레이션</th><th>비주얼</th><th>음악</th></tr>${sc.scenes.map((x) =>
      `<tr><td>${x.id}</td><td>${esc(x.narration)}${x.tts_text && x.tts_text !== x.narration ? `<div class="s">읽기: ${esc(x.tts_text)}</div>` : ''}</td>
      <td><b>${esc(x.visual.type)}</b><div class="s">${esc(x.visual.description)}</div></td>
      <td>${esc(x.music.role)}${x.music.range ? `<div class="s">${x.music.range.start_sec}–${x.music.range.end_sec}s ${x.music.measures ? `(${esc(x.music.measures)}마디)` : ''}</div>` : ''}</td></tr>`).join('')}</table>`;
    if (stage === 'factcheck' && has('03_factcheck.json')) {
      const fc = await getJson('03_factcheck.json');
      html = `<table><tr><th>주장</th><th>종류</th><th>판정</th><th>출처</th></tr>${fc.claims.map((c) =>
        `<tr><td>${esc(c.text)}${c.note ? `<div class="s">${esc(c.note)}</div>` : ''}</td><td>${c.kind === 'fact' ? '사실' : '해석'}</td>
        <td class="verdict v-${esc(c.verdict)}">${esc(c.verdict)}</td><td>${c.sources.map((u) => link(u, '링크')).join(' ')}</td></tr>`).join('')}</table><h3 style="margin-top:20px">최종 대본</h3>` + html;
    }
    return html;
  }
  if (stage === 'music' && has('04_music.json')) {
    const m = await getJson('04_music.json');
    return `<dl class="kv"><dt>방식</dt><dd>${esc(m.mode)}</dd><dt>크레딧</dt><dd>${m.credits.map(esc).join('<br>')}</dd><dt>Content ID</dt><dd>${esc(m.content_id_risk)}</dd></dl>
      ${media('04_audio/', (f) => `<div class="s">${esc(f)}</div><audio controls preload="none" src="${file(f)}"></audio>`)}`;
  }
  if (stage === 'narration' && has('05_narration.json')) {
    const n = await getJson('05_narration.json');
    return `<p>엔진: ${esc(n.engine)}</p>` + n.scenes.map((x) => `<div class="s">장면 ${x.id} · ${x.duration_sec}s</div><audio controls preload="none" src="${file(x.file)}"></audio>`).join('');
  }
  if (stage === 'visuals' && has('06_visuals.json')) {
    const v = await getJson('06_visuals.json');
    return `<p>레이아웃 ${esc(v.layout_variant)} · 팔레트 <span style="background:${esc(v.palette.bg)};color:${esc(v.palette.fg)};padding:2px 8px;border-radius:4px">글자 <b style="color:${esc(v.palette.accent)}">강조</b></span></p>
      <table><tr><th>#</th><th>타입</th><th>내용</th></tr>${v.scenes.map((x) => `<tr><td>${x.id}</td><td>${esc(x.type)}</td><td><pre>${esc(JSON.stringify(x.props, null, 1))}</pre></td></tr>`).join('')}</table>
      <div class="imgs">${media('06_images/', (f) => `<img src="${file(f)}" alt="${esc(f)}">`)}</div>
      ${media('06_scores/', (f) => (f.endsWith('.svg') ? `<div class="svgbox"><img src="${file(f)}" alt="악보"></div>` : ''))}`;
  }
  if (stage === 'edit' && has('07_render/final.mp4')) {
    return `<video controls preload="metadata" poster="${file('07_render/preview.jpg')}" src="${file('07_render/final.mp4')}"></video>`;
  }
  if (stage === 'review' && has('08_review.json')) {
    const r = await getJson('08_review.json');
    return `<p class="verdict ${r.verdict === 'pass' ? 'v-확인' : 'v-거짓'}">${r.verdict === 'pass' ? '통과' : `반려 → ${esc(r.return_to)} 단계로`}</p>
      <ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <div>${Object.entries(r.checks).map(([k, v]) => `<span class="badge ${v ? 'b-info' : 'b-bad'}">${v ? '✓' : '✗'} ${esc(k)}</span>`).join('')}</div>`;
  }
  if (stage === 'upload' && has('09_metadata.json')) {
    const m = await getJson('09_metadata.json');
    const u = has('09_upload.json') ? await getJson('09_upload.json') : null;
    return `<dl class="kv"><dt>제목</dt><dd>${esc(m.title)}</dd><dt>태그</dt><dd>${m.tags.map(esc).join(', ')}</dd></dl><pre>${esc(m.description)}</pre>${pinBox(m.pinned_comment)}
      ${u ? `${Object.entries(u.platforms ?? {}).map(([p, x]) => `<p>${p === 'youtube' ? 'YouTube' : p === 'instagram' ? 'Instagram' : esc(p)}: ${x.status === 'done' ? `✅ ${link(x.url, x.url ?? '올라감')}${x.privacy_status ? ` (${esc(x.privacy_status)})` : ''}` : `❌ ${esc(x.error ?? '')}`}</p>`).join('') || `<p>업로드됨: ${link(u.url)}</p>`}${u.note ? `<p class="badge b-warn">${esc(u.note)}</p>` : ''}` : ''}`;
  }
  return '<p class="empty">아직 결과물이 없습니다.</p>';
}

// 회사 버전 표시: git pull 후 대시보드를 다시 켜지 않았으면 경고
async function showVersion() {
  try {
    const v = await api('/api/version');
    const el = $('#version');
    el.textContent = `버전 ${v.label}`;
    if (v.restart_needed) {
      el.classList.add('stale');
      el.textContent = `버전 ${v.label} → ${v.on_disk.label} 업데이트됨 · 대시보드를 다시 켜세요`;
    }
  } catch {}
}
showVersion();
setInterval(showVersion, 60000);

const es = new EventSource('/api/events');
let t = null;
es.onmessage = (e) => {
  const { project_id } = JSON.parse(e.data);
  clearTimeout(t);
  t = setTimeout(() => { loadSide(); if (view !== 'project' || project_id === current) render(); }, 150);
};
loadSide().then(async () => {
  const list = await api('/api/projects');
  if (!current && list[0]) { current = list[0].project_id; render(); loadSide(); }
});
