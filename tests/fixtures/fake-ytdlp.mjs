// 테스트용 가짜 yt-dlp: --flat-playlist -J <채널 shorts URL> 에 고정된 목록을 JSON으로 출력
// --extractor-args youtube:lang=ko 가 있으면 진짜처럼 한글 제목만 주고 조회수는 빼고 준다.
const args = process.argv.slice(2);
const url = decodeURIComponent(args.at(-1));
const ko = args.includes('youtube:lang=ko');
const sets = {
  '@a': [100, 120, 90, 110, 1000, 105],   // 1000 이 평소(중앙값 107.5)의 약 9.3배
  '@b': [5000, 4000, 6000, 5500, 4500],    // 특출난 것 없음
  '@thin': [10, 20],                         // 영상이 4개 미만 → 건너뜀
  '@한글': [50, 60, 55, 400, null],          // 조회수 없는 항목 포함, 400 이 약 7배
  '@many': [10, 10, 10, 10, 100, 90, 80],   // 잘 된 영상 3개 → 채널당 2개만 남아야 함
  '@nokr': [10, 10, 10, 10, 50],            // 한글 제목 요청만 실패
};
const key = Object.keys(sets).find((k) => url.includes(`/${k}/`));
if (!key || (ko && key === '@nokr')) { process.stderr.write('ERROR: channel not found'); process.exit(1); }
const entries = sets[key].map((v, i) => ({
  id: `${key}-${i}`,
  title: ko ? `${key} 한글 제목 ${i}` : `${key} English title ${i}`,
  ...(ko ? {} : { view_count: v }),
  url: `https://www.youtube.com/shorts/${key}-${i}`, duration: 50,
}));
process.stdout.write(JSON.stringify({ title: key, entries }));
