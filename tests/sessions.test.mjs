import fs from 'fs';

// 수업 회차 계산(공휴일·휴강·격주 요일): npm test
globalThis.window = {};
new Function(fs.readFileSync(new URL('../public/lib/util.js', import.meta.url), 'utf8'))();
const U = window.U;
let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };
const md = l => l.map(d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`).join(',');

// 10월 평일 DBMS: 월수금 / 월수 격주 (금요일은 2주에 한 번)
let c = { days: [1, 3, 5], startDate: '2026-10-19', endDate: '2026-11-11', note: '격주 요일: 월수금 / 월수' };
ok('월수금/월수 격주', md(U.sessions(c)) === '10/19,10/21,10/23,10/26,10/28,11/2,11/4,11/6,11/9,11/11', md(U.sessions(c)));
c.note = '격주 요일: 월수금월수';
ok('붙여 쓴 격주 요일도 읽음', md(U.sessions(c)) === '10/19,10/21,10/23,10/26,10/28,11/2,11/4,11/6,11/9,11/11', md(U.sessions(c)));
// 12월 화목 / 화목금 (성탄절·신정 제외), 화요일 개강
c = { days: [2, 4, 5], startDate: '2026-12-15', endDate: '2027-01-11', note: '격주 요일: 화목 / 화목금' };
ok('화목/화목금 격주 + 공휴일', md(U.sessions(c)) === '12/15,12/17,12/22,12/24,12/29,12/31,1/5,1/7,1/8', md(U.sessions(c)));
// 목요일 개강이어도 그 주가 첫 묶음
c = { days: [1, 3, 5], startDate: '2027-01-14', endDate: '2027-02-12', note: '격주 요일: 월수금 / 월수' };
ok('주 중간 개강', md(U.sessions(c)) === '1/15,1/18,1/20,1/25,1/27,1/29,2/1,2/3,2/10,2/12', md(U.sessions(c)));
// 격주 없는 수업 + 휴강 메모
c = { days: [1, 3], startDate: '2026-09-14', endDate: '2026-10-12', note: '휴강: 09/24,25, 10/05' };
ok('일반 요일 + 휴강', md(U.sessions(c)) === '9/14,9/16,9/21,9/23,9/28,9/30,10/7,10/12', md(U.sessions(c)));
// 휴강 + 보강 (보강일은 수업 요일이 아니어도 들어감)
c = { days: [1, 3], startDate: '2027-04-14', endDate: '2027-05-12', note: '휴강: 05/03, 05/05 / 보강: 04/30' };
ok('휴강 + 보강', md(U.sessions(c)) === '4/14,4/19,4/21,4/26,4/28,4/30,5/10,5/12', md(U.sessions(c)));
// 비고에 실제 수업일이 적혀 있으면 그대로 (보강 등으로 패턴과 다를 때)
c = { days: [2, 4, 5], startDate: '2026-09-15', endDate: '2026-10-16', note: '격주 요일: 화목 / 화목금 / 수업일: 09/15,17,22,29, 10/01,06,08,13,15,16' };
ok('수업일 목록 우선', md(U.sessions(c)) === '9/15,9/17,9/22,9/29,10/1,10/6,10/8,10/13,10/15,10/16', md(U.sessions(c)));
// 달력에서 휴강·보강 바꾸기: 다른 메모와 격주 요일은 그대로
let n = U.noteSet('격주 요일: 월수금 / 월수 / 휴강: 10/05 / 강사 교체', '휴강', ['2026-10-26', '2026-10-21']);
ok('noteSet 휴강 교체', n === '격주 요일: 월수금 / 월수 / 강사 교체 / 휴강: 10/21, 10/26', n);
n = U.noteSet(n, '보강', ['2026-10-31']);
ok('noteSet 보강 추가', n.endsWith(' / 보강: 10/31'), n);
n = U.noteSet(U.noteSet(n, '휴강', []), '보강', []);
ok('noteSet 모두 지움', n === '격주 요일: 월수금 / 월수 / 강사 교체', n);
c = { days: [1, 3], startDate: '2027-04-14', endDate: '2027-05-12', note: U.noteSet(U.noteSet('', '휴강', ['2027-05-03', '2027-05-05']), '보강', ['2027-04-30']) };
ok('noteSet 결과를 회차가 읽음', md(U.sessions(c)) === '4/14,4/19,4/21,4/26,4/28,4/30,5/10,5/12', md(U.sessions(c)));
ok('뒤에 오는 수업일은 요일로 안 읽음', JSON.stringify(U.weekPatterns('격주 요일: 화목 / 화목금 / 수업일: 01/14,19')) === '[[2,4],[2,4,5]]');
ok('격주 아님', U.weekPatterns('휴강: 10/05') === null && U.weekPatterns('격주 요일: 월수금') === null);

// 시간표 짜기 배열: 앞 수업이 끝난 뒤 개강하면 모든 시간대에서 다음 칸
const cl = (name, startDate, endDate) => ({ name, startDate, endDate });
const show = rows => U.planColumns(rows).map(r => Array.from(r, x => x ? x.name : '-').join(',')).join(' | ');
let got = show([
  [cl('파1', '2027-01-08', '2027-01-19'), cl('파2', '2027-01-20', '2027-01-29'), cl('보안', '2027-03-04', '2027-08-07')],
  [cl('리마', '2027-01-29', '2027-02-05')],
  [cl('DB', '2027-01-14', '2027-02-11'), cl('리눅스', '2027-02-16', '2027-03-12')]]);
ok('날짜 순서대로 칸 배열', got === '파1,파2,-,보안 | -,-,리마 | DB,-,-,리눅스', got);
got = show([[cl('A', '2027-01-08', '2027-01-19'), cl('B', '2027-01-08', '2027-01-19'), cl('D', '2027-01-20', '2027-01-29')], [cl('C', '2027-01-08', '2027-01-19'), cl('E', '2027-01-20', '2027-01-29')]]);
ok('같은 시간대가 겹치면 옆 칸', got === 'A,B,D | C,-,E', got);
got = show([[cl('A', '2027-01-08', ''), cl('B', '', '')], []]);
ok('날짜가 비어도 빠지지 않음', got === 'B,A | ', got);

// 녹화본 저장: 안 바꾼 칸은 자동 상태 유지, 바꾼 칸만 손으로 넣은 것
const tmp = { url: 'https://z/t', note: '', auto: true, rid: '1' };
const fin = { url: 'https://z/f', note: 'pw', auto: true, final: true, rid: '1', more: [{ url: 'https://z/2', note: 'p2' }] };
const mr = (...a) => JSON.stringify(U.mergeRecording(...a));
ok('안 바꾸면 자동 표시 유지', mr(tmp, tmp, tmp.url, '') === JSON.stringify(tmp));
ok('열어 둔 사이 완성본이 들어오면 완성본 유지', mr(tmp, fin, tmp.url, '') === JSON.stringify(fin));
ok('빈칸이던 날에 들어온 녹화본도 유지', mr(undefined, fin, '', '') === JSON.stringify(fin));
ok('링크를 바꾸면 손으로 넣은 것', mr(fin, fin, 'https://z/new', 'x') === JSON.stringify({ url: 'https://z/new', note: 'x' }));
ok('메모만 바꾸면 나머지 유지', mr(fin, fin, fin.url, 'x') === JSON.stringify({ ...fin, note: 'x' }));
ok('둘 다 지우면 삭제', mr(fin, fin, '', '') === undefined);

console.log(fails ? `\n${fails}개 실패` : '\n모두 통과');
process.exit(fails ? 1 : 0);
