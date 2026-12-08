import React from 'react';
import { useCurrentFrame, interpolate, Easing } from 'remotion';
import { SAFE } from './theme';
import type { Palette } from './types';

// 채널 오프닝: 첫 장면 위쪽에 1초 남짓 떠 있다가 사라지는 채널 표시
export const Opening: React.FC<{ text: string; durationInFrames: number; palette: Palette }> = ({ text, durationInFrames, palette }) => {
  const frame = useCurrentFrame();
  const fadeOut = Math.max(6, Math.round(durationInFrames * 0.25));
  return (
    <div style={{ position: 'absolute', top: SAFE.top - 120, left: 0, right: 0, display: 'flex', justifyContent: 'center',
      opacity: interpolate(frame, [0, 5, durationInFrames - fadeOut, durationInFrames], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
      scale: interpolate(frame, [0, 8], [0.85, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1) }) }}>
      <div style={{ background: palette.accent, color: palette.bg, fontWeight: 700, fontSize: 52, padding: '14px 34px', borderRadius: 999, letterSpacing: 2, boxShadow: '0 8px 30px rgba(0,0,0,0.35)' }}>
        ♪ {text}
      </div>
    </div>
  );
};
