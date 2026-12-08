export type Palette = { bg: string; fg: string; accent: string };
export type EditScene = {
  id: number; start_frame: number; duration_frames: number; type: string; props: Record<string, any>;
  image_file?: string; score_svg?: string; caption: string; narration_src: string | null; music_offset_frames: number;
  words?: { text: string; start: number; end: number }[];
  character?: { image: string; pose: string; talk_frames: number };
};
export type Opening = { text: string; start_frame: number; duration_frames: number; sting: string | null; sting_volume: number };
export type MusicTrack = { src: string; start_frame: number; duration_frames: number; trim_start_sec: number; volume: number; bed?: boolean; narration_spans?: { from: number; to: number }[] };
export type EditSpec = {
  fps: number; width: number; height: number; palette: Palette; layout_variant: 'A' | 'B' | 'C' | 'D';
  scenes: EditScene[]; music: MusicTrack[]; total_frames: number;
  opening?: Opening;
  duck?: { duck: number; full: number; ramp: number; intro_frames?: number; intro_duck?: number };
  character?: { name: string; size: number; position: string };
};
export type SceneProps = Record<string, any> & {
  palette: Palette; layout: 'A' | 'B' | 'C' | 'D'; durationInFrames: number; image_file?: string; score_svg?: string; music_offset_frames: number;
};
