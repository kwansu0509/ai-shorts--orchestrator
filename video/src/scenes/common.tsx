import React from 'react';
import { useCurrentFrame, interpolate, Easing } from 'remotion';
import { fitFontSize } from '../fit';
import { TEXT_W } from '../theme';

/** 아래에서 떠오르며 나타나는 블록 */
export const Rise: React.FC<{ delay?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ delay = 0, children, style }) => {
  const frame = useCurrentFrame();
  return (
    <div style={{
      ...style,
      opacity: interpolate(frame, [delay, delay + 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
      translate: interpolate(frame, [delay, delay + 18], ['0px 60px', '0px 0px'], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1) }),
    }}>{children}</div>
  );
};

/** 넘치지 않는 큰 글자 */
export const FitText: React.FC<{ text: string; base: number; min?: number; maxLines?: number; width?: number; style?: React.CSSProperties }> = ({ text, base, min = 32, maxLines = 2, width = TEXT_W, style }) => (
  <div style={{ fontSize: fitFontSize(text, { maxWidth: width, maxLines, base, min }), lineHeight: 1.25, wordBreak: 'keep-all', overflowWrap: 'anywhere', maxWidth: width, ...style }}>{text}</div>
);
