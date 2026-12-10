-- 학생 링크 확인 번호 (student_feedback.sql 다음에 실행, 여러 번 실행해도 안전)
-- 링크가 남에게 넘어가도 확인 번호(휴대폰 뒷 4자리, 또는 data.pin)를 모르면 못 봄.
-- 휴대폰 번호가 없는 학생은 번호 없이 열림. 5번 틀리면 10분 잠금.
-- 주의: schema.sql · student_feedback.sql 을 다시 실행하면 옛 함수(토큰만)가 다시 anon 에 열리니, 이 파일도 다시 실행할 것.

create table if not exists public.student_pin_fail (
  student_id text primary key,
  fails int not null default 0,
  locked_until timestamptz
);
alter table public.student_pin_fail enable row level security;
revoke all on public.student_pin_fail from anon, authenticated;

-- null: 없는 링크 / ok / required: 번호 필요 / wrong: 틀림 / locked: 잠김
create or replace function public.student_pin_status(p_token text, p_pin text) returns text
language plpgsql security definer set search_path = public as $$
declare s public.items; want text; f public.student_pin_fail; n int;
begin
  if p_token is null or length(p_token) < 12 then return null; end if;
  select * into s from items where collection = 'students' and data->>'token' = p_token limit 1;
  if not found then return null; end if;
  want := coalesce(nullif(s.data->>'pin', ''), right(regexp_replace(coalesce(s.data->>'phone', ''), '\D', '', 'g'), 4));
  if length(want) < 4 then return 'ok'; end if;
  select * into f from student_pin_fail where student_id = s.id;
  if found and f.locked_until is not null then
    if f.locked_until > now() then return 'locked'; end if;
    delete from student_pin_fail where student_id = s.id;
  end if;
  if coalesce(p_pin, '') = '' then return 'required'; end if;
  if p_pin = want then delete from student_pin_fail where student_id = s.id; return 'ok'; end if;
  insert into student_pin_fail as t (student_id, fails) values (s.id, 1)
  on conflict (student_id) do update set fails = t.fails + 1 returning fails into n;
  if n >= 5 then update student_pin_fail set locked_until = now() + interval '10 minutes' where student_id = s.id; return 'locked'; end if;
  return 'wrong';
end $$;

-- 학생 화면: 번호가 맞으면 기존 student_view 결과, 아니면 {"pin": 상태}
create or replace function public.student_view(p_token text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st text := public.student_pin_status(p_token, p_pin);
begin
  if st is null then return null; end if;
  if st <> 'ok' then return jsonb_build_object('pin', st); end if;
  return public.student_view(p_token);
end $$;

-- 학생 쓰기: 번호가 틀리면 조용히 무시 (에러를 내면 틀린 횟수 기록이 되돌려져 잠금을 피해 갈 수 있음)
create or replace function public.student_set_task(p_token text, p_task text, p_done boolean, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare st text := public.student_pin_status(p_token, p_pin);
begin
  if st is null then raise exception 'invalid'; end if;
  if st = 'ok' then perform public.student_set_task(p_token, p_task, p_done); end if;
end $$;

create or replace function public.student_submit_survey(p_token text, p_class text, p_kind text, p_score int, p_comment text, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare st text := public.student_pin_status(p_token, p_pin);
begin
  if st is null then raise exception 'invalid'; end if;
  if st = 'ok' then perform public.student_submit_survey(p_token, p_class, p_kind, p_score, p_comment); end if;
end $$;

create or replace function public.student_request_meeting(p_token text, p_date text, p_time text, p_text text, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare st text := public.student_pin_status(p_token, p_pin);
begin
  if st is null then raise exception 'invalid'; end if;
  if st = 'ok' then perform public.student_request_meeting(p_token, p_date, p_time, p_text); end if;
end $$;

-- 휴대폰 캘린더 구독(번호를 못 넣음): 일정만, 줌 링크·암호·녹화본·공지·자료는 뺌
create or replace function public.student_calendar(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := public.student_view(p_token);
begin
  if v is null then return null; end if;
  return jsonb_build_object(
    'student', jsonb_build_object('name', v->'student'->'name'),
    'classes', coalesce((select jsonb_agg(c - 'zoom' - 'recordings' - 'notice') from jsonb_array_elements(v->'classes') c), '[]'::jsonb),
    'exams', v->'exams', 'meetings', v->'meetings', 'tasks', v->'tasks');
end $$;

-- 토큰만 받는 옛 함수는 위 함수들만 부름 (학생이 직접 못 부름)
revoke all on function public.student_view(text) from public, anon, authenticated;
revoke all on function public.student_set_task(text, text, boolean) from public, anon, authenticated;
revoke all on function public.student_submit_survey(text, text, text, int, text) from public, anon, authenticated;
revoke all on function public.student_request_meeting(text, text, text, text) from public, anon, authenticated;
revoke all on function public.student_pin_status(text, text) from public, anon, authenticated;
revoke all on function public.student_view(text, text) from public;
revoke all on function public.student_set_task(text, text, boolean, text) from public;
revoke all on function public.student_submit_survey(text, text, text, int, text, text) from public;
revoke all on function public.student_request_meeting(text, text, text, text, text) from public;
revoke all on function public.student_calendar(text) from public;
grant execute on function public.student_view(text, text) to anon, authenticated;
grant execute on function public.student_set_task(text, text, boolean, text) to anon, authenticated;
grant execute on function public.student_submit_survey(text, text, text, int, text, text) to anon, authenticated;
grant execute on function public.student_request_meeting(text, text, text, text, text) to anon, authenticated;
grant execute on function public.student_calendar(text) to anon, authenticated;
