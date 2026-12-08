import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { fitFontSize } from './fit';
import { captionWordStyles, captionGroups } from './captionWords';
import { SAFE, TEXT_W, CAPTION_BOTTOM } from './theme';
import type { Palette } from './types';

type Word = { text: string; start: number; end: number };

// 자막. 단어 시간이 있으면 지금 말하는 단어를 강조색으로(노래방 방식), 없으면 문장 그대로.
export const Caption: React.FC<{ text: string; palette: Palette; words?: Word[] }> = ({ text, palette, words }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!text) return null;
  const size = fitFontSize(text, { maxWidth: TEXT_W - 40, maxLines: 3, base: 46, min: 30 });
  const t = frame / fps;
  return (
    <div style={{ position: 'absolute', left: SAFE.left, right: SAFE.right, bottom: CAPTION_BOTTOM, display: 'flex', justifyContent: 'center' }}>
      <div style={{ background: 'rgba(0,0,0,0.55)', color: palette.fg, padding: '14px 20px', borderRadius: 14, fontSize: size, fontWeight: 400, lineHeight: 1.4, textAlign: 'center', wordBreak: 'keep-all', overflowWrap: 'anywhere', maxWidth: TEXT_W }}>
        {words && words.length
          ? captionGroups(words.map((w) => w.text)).map((group, gi, all) => (
              <React.Fragment key={gi}>
                {/* 한 글자 단어는 뒤 단어와 한 묶음 — 묶음 안에서는 줄을 바꾸지 않는다 */}
                <span style={{ whiteSpace: 'nowrap' }}>
                  {group.map((i, k) => {
                    const w = words[i];
                    const active = t >= w.start && t < w.end;
                    const spoken = t >= w.end;
                    const st = captionWordStyles({ active, spoken }, palette);
                    // 단어마다 굵은 폭의 자리를 잡아 두어, 강조가 옮겨 가도 줄바꿈이 움직이지 않는다
                    return (
                      <React.Fragment key={i}>
                        <span style={st.box}>
                          <span aria-hidden style={st.ghost}>{w.text}</span>
                          <span style={st.shown}>{w.text}</span>
                        </span>
                        {k < group.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    );
                  })}
                </span>
                {gi < all.length - 1 ? ' ' : ''}
              </React.Fragment>
            ))
          : text}
      </div>
    </div>
  );
};
