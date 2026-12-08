import React, { useEffect, useState } from 'react';
import { AbsoluteFill, Sequence, staticFile, continueRender, delayRender } from 'remotion';
import { Audio } from '@remotion/media';
import '@fontsource/noto-sans-kr/400.css';
import '@fontsource/noto-sans-kr/700.css';
import { SCENES } from './scenes';
import { Caption } from './Caption';
import { Opening } from './Opening';
import { bedVolumeAt } from './duck';
import { Character } from './Character';
import { FONT } from './theme';
import type { EditSpec } from './types';

const useFonts = () => {
  const [handle] = useState(() => delayRender('폰트 로딩'));
  useEffect(() => {
    Promise.all([document.fonts.load(`700 64px 'Noto Sans KR'`, '가나다'), document.fonts.load(`400 48px 'Noto Sans KR'`, '가나다')])
      .then(() => document.fonts.ready)
      .finally(() => continueRender(handle));
  }, [handle]);
};

export const Short: React.FC<{ spec: EditSpec }> = ({ spec }) => {
  useFonts();
  return (
    <AbsoluteFill style={{ backgroundColor: spec.palette.bg, color: spec.palette.fg, fontFamily: FONT }}>
      {spec.scenes.map((sc) => {
        const Comp = SCENES[sc.type];
        if (!Comp) throw new Error(`알 수 없는 장면 타입: ${sc.type}`);
        return (
          <Sequence key={sc.id} name={`장면 ${sc.id} · ${sc.type}`} from={sc.start_frame} durationInFrames={sc.duration_frames}>
            <Comp {...sc.props} palette={spec.palette} layout={spec.layout_variant} durationInFrames={sc.duration_frames}
              image_file={sc.image_file} score_svg={sc.score_svg} music_offset_frames={sc.music_offset_frames} />
            {sc.character && spec.character ? (
              <Character image={sc.character.image} talkFrames={sc.character.talk_frames} size={spec.character.size} position={spec.character.position} palette={spec.palette} />
            ) : null}
            <Caption text={sc.caption} palette={spec.palette} words={sc.words} />
            {sc.narration_src ? <Audio src={staticFile(sc.narration_src)} /> : null}
          </Sequence>
        );
      })}
      {spec.opening ? (
        <Sequence name="오프닝" from={spec.opening.start_frame} durationInFrames={spec.opening.duration_frames}>
          <Opening text={spec.opening.text} durationInFrames={spec.opening.duration_frames} palette={spec.palette} />
          {spec.opening.sting ? <Audio src={staticFile(spec.opening.sting)} volume={spec.opening.sting_volume} /> : null}
        </Sequence>
      ) : null}
      {spec.music.map((m, i) => (
        <Sequence key={`m${i}`} name={`음악 ${i + 1}`} from={m.start_frame} durationInFrames={m.duration_frames}>
          <Audio src={staticFile(m.src)} trimBefore={Math.round(m.trim_start_sec * spec.fps)}
            volume={m.bed ? (f: number) => bedVolumeAt(f, m.narration_spans ?? [], spec.duck ?? { duck: 0.22, full: 0.9, ramp: 8 }) : m.volume} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
