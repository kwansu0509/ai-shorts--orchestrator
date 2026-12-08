import React from 'react';
import { AbsoluteFill, useCurrentFrame, interpolate } from 'remotion';
import { FitText } from './common';
import { SAFE, TEXT_W } from '../theme';
import type { SceneProps } from '../types';

const LEVELS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];

// 셈여림 변화(크레센도/디크레센도)를 막대로 보여준다
export const DynamicsMeter: React.FC<SceneProps> = ({ from = 'p', to = 'f', label = '', palette, durationInFrames }) => {
  const frame = useCurrentFrame();
  const a = Math.max(0, LEVELS.indexOf(from));
  const b = Math.max(0, LEVELS.indexOf(to));
  const lv = interpolate(frame, [10, Math.max(11, durationInFrames - 15)], [a, b], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ fontSize: 150, fontWeight: 700, fontStyle: 'italic', fontFamily: 'serif', color: palette.accent }}>{LEVELS[Math.round(lv)]}</div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', height: 360, margin: '40px 0' }}>
        {LEVELS.map((l, i) => (
          <div key={l} style={{ width: (TEXT_W - 14 * 7) / 8, height: 40 + i * 40, borderRadius: 10, background: i <= lv ? palette.accent : 'rgba(255,255,255,0.12)' }} />
        ))}
      </div>
      <FitText text={label} base={56} min={32} style={{ textAlign: 'center' }} />
    </AbsoluteFill>
  );
};
