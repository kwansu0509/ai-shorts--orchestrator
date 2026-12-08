// 글자 폭을 추정해 화면 밖으로 넘치지 않는 글자 크기를 고른다 (한글 1.0em, 라틴 0.55em)
export type FitOptions = { maxWidth: number; maxLines: number; base: number; min: number };

const charEm = (ch: string): number => {
  if (/\s/.test(ch)) return 0.3;
  if (/[ᄀ-ᇿ　-鿿가-힯＀-￯]/.test(ch)) return 1.0;
  if (/[A-Z0-9]/.test(ch)) return 0.65;
  return 0.55;
};

export function fitFontSize(text: string, { maxWidth, maxLines, base, min }: FitOptions): number {
  const em = Array.from(text).reduce((sum, ch) => sum + charEm(ch), 0);
  for (let size = base; size > min; size -= 2) {
    // 줄바꿈 손실을 감안해 줄당 90%만 채운다고 가정
    if (Math.ceil((em * size) / (maxWidth * 0.9)) <= maxLines) return size;
  }
  return min;
}
