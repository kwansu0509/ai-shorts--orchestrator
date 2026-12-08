// 자막 단어 한 개의 모양.
// 굵은 글자는 폭이 넓어서, 말하는 단어만 굵게 하면 줄이 꽉 찼을 때 뒤 단어가 다음 줄로 밀렸다가 돌아온다.
// 그래서 단어마다 "굵게 썼을 때의 폭"으로 자리를 먼저 잡고(ghost, 안 보임) 그 위에 보이는 글자를 겹친다.
type Colors = { fg: string; accent: string };
type State = { active: boolean; spoken: boolean };

export function captionWordStyles({ active, spoken }: State, palette: Colors) {
  return {
    box: { display: 'inline-grid', verticalAlign: 'baseline' } as const,
    ghost: { gridArea: '1 / 1', fontWeight: 700, visibility: 'hidden', whiteSpace: 'nowrap' } as const,
    shown: {
      gridArea: '1 / 1', textAlign: 'center', whiteSpace: 'nowrap',
      color: active ? palette.accent : palette.fg, fontWeight: active ? 700 : 400, opacity: spoken || active ? 1 : 0.75,
    } as const,
  };
}

const syllables = (w: string) => Array.from(w.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')).length;
const endsPhrase = (w: string) => /[.,!?…]['"’”)]*$/.test(w);

/**
 * 줄바꿈 묶음: 한 글자 단어("빈", "이", "그", "첫")는 뒤 단어와 같은 줄에 둔다.
 * 줄 끝에 혼자 남으면 뜻이 달리 읽힌다("빈 / 사람들이여" → 비어 있는?). 쉼표·마침표로 끝난 한 글자는 구절 끝이라 붙이지 않는다.
 * 돌려주는 값: 단어 번호 묶음의 배열. 한 묶음은 세 단어까지.
 */
export function captionGroups(words: string[], maxGroup = 3): number[][] {
  const groups: number[][] = [];
  let cur: number[] = [];
  words.forEach((w, i) => {
    cur.push(i);
    const glue = i < words.length - 1 && syllables(w) === 1 && !endsPhrase(w) && cur.length < maxGroup;
    if (!glue) { groups.push(cur); cur = []; }
  });
  if (cur.length) groups.push(cur);
  return groups;
}
