export const FONT = "'Noto Sans KR', sans-serif";
// 쇼츠 화면(1080x1920)에서 유튜브 UI에 가리지 않게 쓰는 영역. 숫자는 화면 아래에서부터의 거리(px)
// 아래 약 520px는 쇼츠 제목·설명·버튼이 덮으므로 비워 둔다
// 개선 지침 v1 4번: 오른쪽 약 150px는 좋아요·댓글·공유 버튼, 아래 약 400px는 제목·채널명이 덮는다
export const CAPTION_BOTTOM = 600;   // 자막 상자 아래끝 — 자막이 화면 높이 55~70% 사이에 오게
export const CHARACTER_BOTTOM = 840; // 템포 액자 아래끝(3줄 자막 위)
export const SAFE = { left: 60, right: 150, top: 220, bottom: 860 }; // 장면 내용(글자·악보)이 쓰는 영역의 여백
export const W = 1080;
export const TEXT_W = W - SAFE.left - SAFE.right;
export type Layout = 'A' | 'B' | 'C' | 'D';
// A·C: 가운데 정렬 / B: 왼쪽 정렬 / D: 왼쪽 정렬 + 위쪽 배치
export const align = (layout: Layout) => (layout === 'B' || layout === 'D' ? 'left' : 'center') as 'left' | 'center';
export const layoutBox = (layout: Layout) => ({
  justifyContent: layout === 'D' ? 'flex-start' : 'center',
  alignItems: layout === 'B' || layout === 'D' ? 'flex-start' : 'center',
  textAlign: align(layout),
}) as const;
