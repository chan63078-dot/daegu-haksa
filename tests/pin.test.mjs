import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';

// 학생 링크 확인 번호(휴대폰 뒷 4자리) 검증: npm test
const read = f => fs.readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8');
const db = new PGlite();
let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };
const tryq = async q => { try { await db.query(q); return 'ok'; } catch (e) { return e.message; } };
const view = async (t, p) => (await db.query(`select student_view($1, $2) v`, [t, p])).rows[0].v;

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
`);
await db.exec(read('schema.sql'));
await db.exec(read('student_feedback.sql'));
await db.exec(read('student_pin.sql'));
await db.query(`insert into items (collection,id,data,student_id) values
  ('students','s1','{"name":"학생1","token":"tok-s1-aaaaaaaa","phone":"010-1234-5678","classIds":["c1"]}','s1'),
  ('students','s2','{"name":"학생2","token":"tok-s2-bbbbbbbb","classIds":["c1"]}','s2'),
  ('classes','c1','{"name":"파이썬","zoom":{"url":"https://zoom.us/j/1","pw":"x"},"days":[1],"start":"19:00","end":"22:00"}',null),
  ('tasks','k1','{"title":"과제","done":false}','s1')`);
await db.exec(`update items set student_id = 's1' where id = 'k1'`);

await db.exec(`set role anon`);
ok('번호 없으면 요구', (await view('tok-s1-aaaaaaaa', null))?.pin === 'required');
ok('틀리면 wrong', (await view('tok-s1-aaaaaaaa', '0000'))?.pin === 'wrong');
ok('맞으면 화면', (await view('tok-s1-aaaaaaaa', '5678'))?.student?.name === '학생1');
ok('없는 링크', (await view('tok-xx-zzzzzzzz', '5678')) === null);
ok('휴대폰 없는 학생은 번호 없이', (await view('tok-s2-bbbbbbbb', ''))?.student?.name === '학생2');
ok('옛 함수(토큰만) 막힘', /permission/.test(await tryq(`select student_view('tok-s1-aaaaaaaa')`)));
ok('옛 할 일 함수 막힘', /permission/.test(await tryq(`select student_set_task('tok-s1-aaaaaaaa','k1',true)`)));
ok('잠금 테이블 못 봄', /permission/.test(await tryq(`select * from student_pin_fail`)));

await tryq(`select student_set_task('tok-s1-aaaaaaaa','k1',true,'9999')`);
await db.exec(`reset role`);
ok('틀린 번호로 할 일 체크 무시', (await db.query(`select data->>'done' d from items where id='k1'`)).rows[0].d === 'false');
await db.exec(`set role anon`);
await tryq(`select student_set_task('tok-s1-aaaaaaaa','k1',true,'5678')`);
await db.exec(`reset role`);
ok('맞는 번호로 할 일 체크', (await db.query(`select data->>'done' d from items where id='k1'`)).rows[0].d === 'true');
await db.exec(`set role anon`);
ok('맞는 번호로 면담 신청', (await tryq(`select student_request_meeting('tok-s1-aaaaaaaa', to_char(now() + interval '2 day','YYYY-MM-DD'), '', '질문', '5678')`)) === 'ok');

for (let i = 0; i < 5; i++) await view('tok-s1-aaaaaaaa', '1111');
ok('5번 틀리면 잠금', (await view('tok-s1-aaaaaaaa', '1111'))?.pin === 'locked');
ok('잠기면 맞는 번호도 막힘', (await view('tok-s1-aaaaaaaa', '5678'))?.pin === 'locked');
await db.exec(`reset role; update student_pin_fail set locked_until = now() - interval '1 minute'; set role anon`);
ok('10분 지나면 풀림', (await view('tok-s1-aaaaaaaa', '5678'))?.student?.name === '학생1');

const cal = (await db.query(`select student_calendar('tok-s1-aaaaaaaa') v`)).rows[0].v;
ok('캘린더: 수업 있음', cal.classes.length === 1 && cal.classes[0].name === '파이썬');
ok('캘린더: 줌 링크·암호 없음', !JSON.stringify(cal).includes('zoom'));
ok('캘린더: 없는 링크', (await db.query(`select student_calendar('tok-xx-zzzzzzzz') v`)).rows[0].v === null);

console.log(fails ? `\n${fails}개 실패` : '\n모두 통과');
process.exit(fails ? 1 : 0);
