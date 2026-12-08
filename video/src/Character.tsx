import React from 'react';
import { Img, staticFile, useCurrentFrame, interpolate, Easing } from 'remotion';
import { SAFE, CHARACTER_BOTTOM } from './theme';
import type { Palette } from './types';

// 채널 캐릭터(템포): 왼쪽 아래 동그란 액자. 말하는 동안(talkFrames)은 살짝 들썩이고, 쉴 때는 숨 쉬듯 천천히.
export const Character: React.FC<{ image: string; talkFrames: number; size: number; position: string; palette: Palette }> = ({ image, talkFrames, size, position, palette }) => {
  const frame = useCurrentFrame();
  const talking = frame < talkFrames;
  const bob = talking ? Math.abs(Math.sin(frame / 3.2)) * 10 : Math.sin(frame / 18) * 3;
  const tilt = talking ? Math.sin(frame / 5) * 2 : 0;
  const enter = interpolate(frame, [0, 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1) });
  const left = position === 'bottom-right' ? undefined : SAFE.left - 20;
  const right = position === 'bottom-right' ? SAFE.right - 20 : undefined;
  return (
    <div style={{ position: 'absolute', left, right, bottom: CHARACTER_BOTTOM, width: size, height: size,
      opacity: enter, translate: `0px ${(-bob + (1 - enter) * 40).toFixed(1)}px`, rotate: `${tilt.toFixed(2)}deg` }}>
      <div style={{ width: '100%', height: '100%', borderRadius: '50%', overflow: 'hidden', background: '#fbf5ea',
        border: `8px solid ${palette.accent}`, boxShadow: '0 10px 30px rgba(0,0,0,0.35)' }}>
        <Img src={staticFile(image)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 30%', scale: 1.15 }} />
      </div>
    </div>
  );
};
