import React from 'react';
import { AbsoluteFill } from 'remotion';
import { Rise, FitText } from './common';
import { SAFE, layoutBox } from '../theme';
import type { SceneProps } from '../types';

export const KineticText: React.FC<SceneProps> = ({ lines = [], palette, layout }) => (
  <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, ...layoutBox(layout) }}>
    {(lines as string[]).map((l, i) => (
      <Rise key={i} delay={i * 10}>
        <FitText text={l} base={i === lines.length - 1 ? 104 : 80} min={40} style={{ fontWeight: 700, color: i === lines.length - 1 ? palette.accent : palette.fg, marginBottom: 16 }} />
      </Rise>
    ))}
  </AbsoluteFill>
);
