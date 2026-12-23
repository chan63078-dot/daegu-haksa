// 끝난 녹화 중 10분 이상인 것(시작 순서대로 1부, 2부…). 합친 길이가 need(분)에 못 미치면 빈 배열
export type Rec = { m: any; len: number; live: boolean };
export function finishedParts(list: Rec[], need: number): Rec[] {
  const parts = list.filter(x => !x.live && x.len >= 10 && x.m.share_url)
    .sort((a, b) => Date.parse(a.m.start_time) - Date.parse(b.m.start_time));
  return parts.reduce((s, x) => s + x.len, 0) >= need ? parts : [];
}
