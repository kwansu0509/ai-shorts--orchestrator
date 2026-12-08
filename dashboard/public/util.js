// 대시보드 공용 함수 (브라우저와 node 테스트 양쪽에서 사용)
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** http(s) 주소만 링크로 허용 (javascript: 등 차단) */
export function safeUrl(u) {
  const s = String(u ?? '').trim();
  return /^https?:\/\//i.test(s) ? s : null;
}

/** 안전한 링크 HTML. 허용되지 않는 주소는 글자로만 표시 */
export const link = (u, label) => { const s = safeUrl(u); return s ? `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(label ?? s)}</a>` : esc(label ?? u ?? ''); };

/** 프로젝트 파일 경로를 세그먼트별로 인코딩 */
export const encPath = (p) => String(p).split('/').map(encodeURIComponent).join('/');
