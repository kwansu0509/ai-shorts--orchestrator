import React from 'react';
import { Composition } from 'remotion';
import { Short } from './Short';
import type { EditSpec } from './types';

const empty: EditSpec = { fps: 30, width: 1080, height: 1920, palette: { bg: '#111', fg: '#fff', accent: '#e3b04b' }, layout_variant: 'A', scenes: [], music: [], total_frames: 30 };

export const Root: React.FC = () => (
  <Composition
    id="Short"
    component={Short as any}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={30}
    defaultProps={{ spec: empty }}
    calculateMetadata={({ props }: any) => ({ durationInFrames: Math.max(1, props.spec.total_frames), fps: props.spec.fps })}
  />
);
