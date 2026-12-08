import type React from 'react';
import types from './types.json';
import { KineticText } from './KineticText';
import { ScoreHighlight } from './ScoreHighlight';
import { LyricTranslation } from './LyricTranslation';
import { Timeline } from './Timeline';
import { ComposerCard } from './ComposerCard';
import { AiImage } from './AiImage';
import { Comparison } from './Comparison';
import { DynamicsMeter } from './DynamicsMeter';
import { Quote } from './Quote';
import { Hook } from './Hook';
import type { SceneProps } from '../types';

export const SCENES: Record<string, React.FC<SceneProps>> = {
  'kinetic-text': KineticText,
  'score-highlight': ScoreHighlight,
  'lyric-translation': LyricTranslation,
  timeline: Timeline,
  'composer-card': ComposerCard,
  'ai-image': AiImage,
  comparison: Comparison,
  'dynamics-meter': DynamicsMeter,
  quote: Quote,
  hook: Hook,
};

// types.json과 컴포넌트 목록이 어긋나면 번들 시점에 바로 알 수 있게
for (const t of types as string[]) if (!SCENES[t]) throw new Error(`컴포넌트 없음: ${t}`);
