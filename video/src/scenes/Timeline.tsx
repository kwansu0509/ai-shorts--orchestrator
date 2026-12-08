import React from 'react';
import { AbsoluteFill, useCurrentFrame, interpolate } from 'remotion';
import { Rise, FitText } from './common';
import { SAFE, TEXT_W } from '../theme';
import type { SceneProps } from '../types';

export const Timeline: React.FC<SceneProps> = ({ events = [], palette }) => {
  const frame = useCurrentFrame();
  const step = 18;
  return (
    <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, justifyContent: 'center' }}>
      <div style={{ position: 'relative', paddingLeft: 70 }}>
        <div style={{ position: 'absolute', left: 24, top: 10, width: 6, background: palette.accent, borderRadius: 3,
          height: `${interpolate(frame, [0, step * Math.max(1, events.length)], [0, 100], { extrapolateRight: 'clamp' })}%` }} />
        {(events as any[]).map((e, i) => (
          <Rise key={i} delay={i * step} style={{ marginBottom: 70, position: 'relative' }}>
            <div style={{ position: 'absolute', left: -60, top: 18, width: 30, height: 30, borderRadius: 15, background: palette.accent }} />
            <div style={{ fontSize: 76, fontWeight: 700, color: palette.accent }}>{e.year}</div>
            <FitText text={e.label} base={52} min={32} width={TEXT_W - 70} />
          </Rise>
        ))}
      </div>
    </AbsoluteFill>
  );
};
