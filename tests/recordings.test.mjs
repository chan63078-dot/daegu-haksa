import assert from 'node:assert/strict';
import { finishedParts } from '../supabase/functions/zoom-recordings/pick.ts';

// 나뉜 녹화 확정 규칙: npm test
const rec = (id, at, len, live = false, share = true) => ({ m: { id, start_time: `2026-12-17T${at}:00Z`, share_url: share ? 'u' : '' }, len, live });
const ids = (l, need = 90) => finishedParts(l, need).map(x => x.m.id).join(',');

assert.equal(ids([rec('b', '12:00', 89), rec('a', '10:00', 60)]), 'a,b', '합쳐서 절반 이상이면 시작 순서대로');
assert.equal(ids([rec('a', '10:00', 170), rec('t', '09:00', 3)]), 'a', '10분 미만은 뺌');
assert.equal(ids([rec('a', '10:00', 40), rec('b', '11:00', 49)]), '', '합쳐도 모자라면 확정 안 함');
assert.equal(ids([rec('a', '10:00', 60), rec('b', '11:00', 60, true)]), '', '녹화 중인 것은 안 셈');
assert.equal(ids([rec('a', '10:00', 60), rec('b', '11:00', 60, false, false)]), '', '공유 링크 없는 것은 안 셈');
assert.equal(ids([rec('a', '10:00', 9)], 0), '', '짧은 것뿐이면 빈 배열');
console.log('PASS 나뉜 녹화 확정 규칙');
