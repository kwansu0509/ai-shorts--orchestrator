// 깔리는 음악의 음량: 내레이션 구간(spans)에서는 duck, 그 밖에서는 full, 경계는 ramp 프레임 동안 부드럽게
export type Span = { from: number; to: number };
// intro_frames 동안(영상 첫 몇 초)은 내레이션 밑에서도 intro_duck 만큼 크게 — 곡의 유명한 선율이 들리게(개선 지침 v1 1번)
export type DuckOptions = { duck: number; full: number; ramp: number; intro_frames?: number; intro_duck?: number };

export function bedVolumeAt(frame: number, spans: Span[], { duck: baseDuck, full, ramp, intro_frames = 0, intro_duck }: DuckOptions): number {
  const duck = intro_duck !== undefined && frame < intro_frames ? Math.max(baseDuck, intro_duck) : baseDuck;
  let level = 0; // 0 = full, 1 = duck
  for (const s of spans) {
    if (frame >= s.from && frame < s.to) return duck;
    if (frame >= s.to && frame < s.to + ramp) level = Math.max(level, 1 - (frame - s.to) / ramp);
    if (frame < s.from && frame >= s.from - ramp) level = Math.max(level, 1 - (s.from - frame) / ramp);
  }
  return +(full - (full - duck) * level).toFixed(4);
}
