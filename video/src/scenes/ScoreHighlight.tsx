import React, { useEffect, useState } from 'react';
import { AbsoluteFill, staticFile, delayRender, continueRender, cancelRender, useCurrentFrame, useVideoConfig } from 'remotion';
import { SAFE, TEXT_W } from '../theme';
import { fitFontSize } from '../fit';
import type { SceneProps } from '../types';

// 악보 SVG를 보여주고, 음악 진행에 맞춰 현재 마디를 강조
// text(선택): 악보 위 빈 공간에 장면 내내 보이는 설명 문구. measure_label(선택): "1–4마디" 대신 쓸 표시(예: "첫 주제")
export const ScoreHighlight: React.FC<SceneProps> = ({ score_svg, measures = [], highlight = [], palette, music_offset_frames, static_highlight = false, text, measure_label }) => {
  const [svg, setSvg] = useState<string | null>(null);
  const [handle] = useState(() => delayRender('악보 SVG 로딩'));
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  useEffect(() => {
    if (!score_svg) { continueRender(handle); return; }
    fetch(staticFile(score_svg)).then((r) => { if (!r.ok) throw new Error(`악보 SVG 없음: ${score_svg}`); return r.text(); })
      .then((t) => { setSvg(t); continueRender(handle); }, (e) => cancelRender(e));
  }, [score_svg, handle]);
  const t = (frame - music_offset_frames) / fps;
  const current = (measures as any[]).find((m) => t >= m.start_sec && t < m.end_sec && (highlight.length === 0 || highlight.includes(m.n)));
  // Verovio SVG는 currentColor로 그려지므로 color만 바꾼다
  const lit = static_highlight ? (measures as any[]).filter((m) => highlight.includes(m.n)) : current ? [current] : [];
  const css = `.score svg{width:100%;height:auto;color:${palette.fg};fill:${palette.fg}}` +
    lit.map((m) => `.score #${m.id}{color:${palette.accent};fill:${palette.accent}}`).join('');
  return (
    <AbsoluteFill style={{ padding: `${SAFE.top}px ${SAFE.right}px ${SAFE.bottom}px ${SAFE.left / 2}px`, justifyContent: 'center' }}>
      {text ? (
        <div style={{ position: 'absolute', top: SAFE.top, left: SAFE.left, right: SAFE.right, textAlign: 'center', color: palette.fg, fontWeight: 700, lineHeight: 1.3, wordBreak: 'keep-all', overflowWrap: 'anywhere',
          fontSize: fitFontSize(String(text), { maxWidth: TEXT_W, maxLines: 3, base: 60, min: 36 }) }}>
          {String(text)}
        </div>
      ) : null}
      <div style={{ fontSize: 44, fontWeight: 700, color: palette.accent, marginBottom: 30, textAlign: 'center' }}>
        {measure_label ? String(measure_label) : static_highlight && highlight.length ? `${Math.min(...highlight)}–${Math.max(...highlight)}마디` : current ? `${current.n}마디` : '악보'}
      </div>
      <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 24, padding: 24 }}>
        <style>{css}</style>
        {svg ? <div className="score" dangerouslySetInnerHTML={{ __html: svg }} /> : null}
      </div>
    </AbsoluteFill>
  );
};
