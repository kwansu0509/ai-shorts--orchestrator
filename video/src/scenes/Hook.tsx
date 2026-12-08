import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, interpolate, Easing } from 'remotion';
import { FitText } from './common';
import { SAFE, TEXT_W } from '../theme';
import type { SceneProps } from '../types';

// 첫 장면 전용(개선 지침 v1 1번): 0프레임부터 배경 이미지와 훅 문구가 다 보인다.
// 글자는 투명에서 떠오르지 않고, 0.27초 동안 살짝 줄어들며 자리 잡을 뿐이다.
// 배경 이미지가 없으면(Codex 실패) 오선지 무늬 배경(background: 'staff')으로 대신한다.
const Staff: React.FC<{ color: string }> = ({ color }) => (
  <svg width="100%" height="100%" viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0 }}>
    {[260, 620, 980, 1340, 1700].map((y0) => (
      <g key={y0} stroke={color} strokeOpacity={0.16} strokeWidth={4}>
        {[0, 1, 2, 3, 4].map((i) => <line key={i} x1={0} x2={1080} y1={y0 + i * 34} y2={y0 + i * 34} />)}
      </g>
    ))}
    {[[180, 330, '♪'], [760, 700, '♫'], [420, 1050, '♩'], [880, 1420, '♪'], [260, 1760, '♫']].map(([x, y, t], i) => (
      <text key={i} x={x as number} y={y as number} fontSize={150} fill={color} fillOpacity={0.14}>{t}</text>
    ))}
  </svg>
);

export const Hook: React.FC<SceneProps> = ({ lines = [], image_file, background, palette, durationInFrames }) => {
  const frame = useCurrentFrame();
  const settle = interpolate(frame, [0, 8], [1.04, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1) });
  const ls = (lines as string[]).slice(0, 2);
  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 35%, ${palette.accent}33, ${palette.bg} 70%)` }}>
      {image_file ? (
        <Img src={staticFile(image_file)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
          scale: interpolate(frame, [0, durationInFrames], [1, 1.06], { extrapolateRight: 'clamp' }) }} />
      ) : background === 'staff' || !image_file ? <Staff color={palette.fg} /> : null}
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${palette.bg}99 0%, ${palette.bg}55 45%, ${palette.bg}dd 100%)` }} />
      <AbsoluteFill style={{ padding: `${SAFE.top + 120}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left}px`, justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ scale: settle }}>
          {ls.map((l, i) => (
            <FitText key={i} text={l} base={ls.length === 1 ? 128 : 112} min={60} maxLines={ls.length === 1 ? 2 : 1} width={TEXT_W}
              style={{ fontWeight: 700, color: i === ls.length - 1 ? palette.accent : palette.fg, textShadow: '0 6px 30px rgba(0,0,0,0.8)', marginBottom: 12, lineHeight: 1.15 }} />
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
