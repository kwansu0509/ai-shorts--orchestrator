import React from 'react';
import { AbsoluteFill } from 'remotion';
import { Rise, FitText } from './common';
import { SAFE, align, layoutBox } from '../theme';
import type { SceneProps } from '../types';

export const Quote: React.FC<SceneProps> = ({ text = '', source = '', palette, layout }) => (
  <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, justifyContent: layoutBox(layout).justifyContent, textAlign: align(layout) }}>
    <div style={{ fontSize: 200, lineHeight: 0.6, color: palette.accent, fontFamily: 'serif' }}>“</div>
    <Rise><FitText text={text} base={64} min={34} maxLines={5} style={{ fontWeight: 700 }} /></Rise>
    <Rise delay={14}><div style={{ fontSize: 38, marginTop: 30, color: palette.accent }}>— {source}</div></Rise>
  </AbsoluteFill>
);
