import React from 'react';
import { AbsoluteFill } from 'remotion';
import { Rise, FitText } from './common';
import { SAFE, align, layoutBox } from '../theme';
import type { SceneProps } from '../types';

export const LyricTranslation: React.FC<SceneProps> = ({ original = [], translation = [], language = '', palette, layout }) => (
  <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, justifyContent: layoutBox(layout).justifyContent, textAlign: align(layout) }}>
    {language ? <div style={{ fontSize: 34, color: palette.accent, marginBottom: 24 }}>{language} 원문</div> : null}
    {(original as string[]).map((line, i) => (
      <Rise key={i} delay={i * 12} style={{ marginBottom: 28 }}>
        <FitText text={line} base={62} min={34} style={{ fontStyle: 'italic', fontWeight: 700 }} />
        <FitText text={translation[i] ?? ''} base={48} min={30} style={{ color: palette.accent, marginTop: 8 }} />
      </Rise>
    ))}
  </AbsoluteFill>
);
