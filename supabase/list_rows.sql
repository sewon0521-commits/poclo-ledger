-- 목록을 한 줄씩 저장 (2026-12-24)
--
-- 12/23 밤 ERP 서버가 멈췄다 — 신상 관리 상품 1,233개가 settings 한 칸(2.1MB)이라 '요청함' 하나 눌러도 통째로 읽고 통째로 썼다.
-- 이제 상품 하나 = 한 줄. 저장할 때 바뀐 줄만 보내고, 다른 화면은 그 뒤에 바뀐 줄만 받는다.
--   settings 의 그 키(머리)는 {"split": true, "gen": "...", "tags": [...]} 만 남고 updated_at = 마지막으로 바뀐 시각(예전 4초 확인이 그대로 된다)
--   지운 줄은 gone = true 로 남긴다(다른 화면이 지워진 걸 알아야 하고, 잘못 지우면 되살릴 수 있게)
-- 쓰는 곳: 앱 src/lib/rowStore.js(shoot.js loadKey·changeKey 가 부른다) · 사무실 PC poclo-cafe24/split_rows.py
-- 여러 번 실행해도 안전하다. 옮기기·되돌리기는 list_rows_옮기기.sql

create table if not exists public.list_rows (
  list       text not null,
  id         text not null,
  pos        double precision not null default 0,
  value      jsonb not null,
  gone       boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (list, id)
);
create index if not exists list_rows_since on public.list_rows (list, updated_at);

alter table public.list_rows enable row level security;
drop policy if exists "로그인한 사람은 목록 줄 전부" on public.list_rows;
create policy "로그인한 사람은 목록 줄 전부" on public.list_rows
  for all to authenticated using (true) with check (true);
revoke all on public.list_rows from anon;
grant select, insert, update, delete on public.list_rows to authenticated;

-- 읽기: p_since 가 없으면 전부, 있으면 그 뒤에 바뀐 줄만(지운 줄은 g = true). 머리와 줄을 한 순간의 값으로 읽는다
create or replace function public.rows_load(p_list text, p_since timestamptz default null)
returns json language sql stable security invoker set search_path = '' as $$
  select case when coalesce((s.value->>'split')::boolean, false) then json_build_object(
    'split', true,
    'at', s.updated_at,
    'gen', s.value->>'gen',
    'n', (select count(*) from public.list_rows r where r.list = p_list and not r.gone),
    'rows', (select coalesce(json_agg(json_build_object('i', r.id, 'p', r.pos, 'g', r.gone, 'v', case when r.gone then null else r.value end) order by r.pos), '[]'::json)
             from public.list_rows r
             where r.list = p_list and ((p_since is null and not r.gone) or r.updated_at > p_since))
  ) else json_build_object('split', false) end
  from public.settings s where s.key = p_list
$$;

-- 쓰기: 읽은 뒤로 아무도 안 썼을 때만(p_base = 읽었을 때의 at). p_tag = 이 저장의 이름표 — 답을 못 받아 다시 보낸 저장이면 두 번 넣지 않는다
create or replace function public.rows_save(p_list text, p_base timestamptz, p_put jsonb, p_del text[], p_tag text default null)
returns json language plpgsql security invoker set search_path = '' as $$
declare
  h record;
  t timestamptz;
  live int;
  tags jsonb;
begin
  select s.updated_at, s.value into h from public.settings s where s.key = p_list for update;
  if not found or not coalesce((h.value->>'split')::boolean, false) then
    return json_build_object('ok', false, 'split', false);
  end if;
  tags := coalesce(h.value->'tags', '[]'::jsonb);
  if p_tag is not null and tags ? p_tag then
    return json_build_object('ok', true, 'dup', true, 'split', true, 'at', h.updated_at);
  end if;
  if p_base is distinct from h.updated_at then
    return json_build_object('ok', false, 'split', true, 'at', h.updated_at);
  end if;
  select count(*) into live from public.list_rows r where r.list = p_list and not r.gone;
  -- 한 번에 너무 많이 지우는 저장은 막는다(빈 목록을 잘못 쓰는 사고)
  if coalesce(array_length(p_del, 1), 0) > greatest(60, live / 5) then
    raise exception '한 번에 %개를 지우는 저장이라 막았어요. 새로고침한 뒤 다시 해 주세요.', array_length(p_del, 1);
  end if;
  t := date_trunc('milliseconds', greatest(clock_timestamp(), h.updated_at + interval '1 millisecond'));
  insert into public.list_rows as r (list, id, pos, value, gone, updated_at)
    select p_list, x->>'i', (x->>'p')::double precision, x->'v', false, t
    from jsonb_array_elements(coalesce(p_put, '[]'::jsonb)) x
    on conflict (list, id) do update set pos = excluded.pos, value = excluded.value, gone = false, updated_at = excluded.updated_at;
  update public.list_rows r set gone = true, updated_at = t where r.list = p_list and r.id = any(coalesce(p_del, '{}')) and not r.gone;
  if p_tag is not null then
    tags := tags || to_jsonb(p_tag);
    if jsonb_array_length(tags) > 40 then
      select jsonb_agg(e order by o) into tags from jsonb_array_elements(tags) with ordinality z(e, o) where o > jsonb_array_length(h.value->'tags') + 1 - 40;
    end if;
  end if;
  update public.settings s set updated_at = t, value = jsonb_build_object('split', true, 'gen', h.value->'gen', 'tags', tags) where s.key = p_list;
  select count(*) into live from public.list_rows r where r.list = p_list and not r.gone;
  return json_build_object('ok', true, 'split', true, 'at', t, 'n', live);
end $$;

revoke all on function public.rows_load(text, timestamptz) from public, anon;
revoke all on function public.rows_save(text, timestamptz, jsonb, text[], text) from public, anon;
grant execute on function public.rows_load(text, timestamptz) to authenticated;
grant execute on function public.rows_save(text, timestamptz, jsonb, text[], text) to authenticated;

-- 새로고침 안 한 옛 화면이 나눠진 목록 위에 통째로 쓰는 것을 막는다(되돌리기 할 때만 poclo.unsplit = on)
create or replace function public.guard_split() returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce((old.value->>'split')::boolean, false) and coalesce(current_setting('poclo.unsplit', true), '') <> 'on' then
    if tg_op = 'DELETE' then
      raise exception '한 줄씩 저장하는 목록이라 통째로 지울 수 없어요.';
    end if;
    if new.key is distinct from old.key or not coalesce((new.value->>'split')::boolean, false) or new.value ? 'items' then
      raise exception 'ERP가 새 저장 방식으로 바뀌었어요. 새로고침한 뒤 다시 눌러 주세요.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists guard_split on public.settings;
-- 나눈 목록의 키에만 건다(다른 큰 칸까지 매번 풀어 보지 않게) — 목록을 더 나누면 여기에도 더할 것
create trigger guard_split before update or delete on public.settings for each row when (old.key in ('shoot_items', 'zz_split_test')) execute function public.guard_split();
