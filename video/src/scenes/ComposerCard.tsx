import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { Rise, FitText } from './common';
import { SAFE } from '../theme';
import type { SceneProps } from '../types';

export const ComposerCard: React.FC<SceneProps> = ({ name = '', years = '', subtitle = '', image_file, palette }) => (
  <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
    {image_file ? <Img src={staticFile(image_file)} style={{ width: 520, height: 640, objectFit: 'cover', borderRadius: 32, marginBottom: 40, border: `6px solid ${palette.accent}` }} /> : null}
    <Rise><FitText text={name} base={88} min={44} style={{ fontWeight: 700 }} /></Rise>
    <Rise delay={8}><div style={{ fontSize: 44, color: palette.accent, marginTop: 12 }}>{years}</div></Rise>
    <Rise delay={16}><FitText text={subtitle} base={46} min={30} style={{ marginTop: 20, opacity: 0.85 }} /></Rise>
  </AbsoluteFill>
);
