import React from 'react';
import { AbsoluteFill } from 'remotion';
import { Rise, FitText } from './common';
import { SAFE, TEXT_W } from '../theme';
import type { SceneProps } from '../types';

const Card: React.FC<{ label: string; value: string; color: string; delay: number }> = ({ label, value, color, delay }) => (
  <Rise delay={delay} style={{ flex: 1, background: 'rgba(255,255,255,0.06)', borderRadius: 28, padding: 32, textAlign: 'center' }}>
    <FitText text={label} base={44} min={28} width={(TEXT_W - 100) / 2} style={{ opacity: 0.8 }} />
    <FitText text={value} base={72} min={36} width={(TEXT_W - 100) / 2} style={{ fontWeight: 700, color, marginTop: 16 }} />
  </Rise>
);

export const Comparison: React.FC<SceneProps> = ({ left = {}, right = {}, palette }) => (
  <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, justifyContent: 'center' }}>
    <div style={{ display: 'flex', gap: 36, alignItems: 'stretch' }}>
      <Card label={left.label ?? ''} value={left.value ?? ''} color={palette.fg} delay={0} />
      <div style={{ alignSelf: 'center', fontSize: 56, fontWeight: 700, color: palette.accent }}>vs</div>
      <Card label={right.label ?? ''} value={right.value ?? ''} color={palette.accent} delay={10} />
    </div>
  </AbsoluteFill>
);
