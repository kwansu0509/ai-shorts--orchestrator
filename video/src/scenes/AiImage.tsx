import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, interpolate } from 'remotion';
import { FitText } from './common';
import { SAFE } from '../theme';
import type { SceneProps } from '../types';

// AI 생성 이미지 + 느린 확대(Ken Burns)
export const AiImage: React.FC<SceneProps> = ({ image_file, caption = '', palette, durationInFrames }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      {image_file ? (
        <Img src={staticFile(image_file)} style={{ width: '100%', height: '100%', objectFit: 'cover',
          scale: interpolate(frame, [0, durationInFrames], [1, 1.08], { extrapolateRight: 'clamp' }) }} />
      ) : null}
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${palette.bg}00 40%, ${palette.bg}dd 100%)` }} />
      {caption ? (
        <AbsoluteFill style={{ justifyContent: 'flex-start', padding: `${SAFE.top}px ${SAFE.right}px 0 ${SAFE.left}px`, textAlign: 'center' }}>
          <FitText text={caption} base={72} min={36} style={{ fontWeight: 700, textShadow: '0 4px 24px rgba(0,0,0,0.7)' }} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
