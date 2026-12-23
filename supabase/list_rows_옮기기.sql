-- 신상 관리 상품을 한 줄씩 저장으로 옮기기 / 되돌리기 (2026-12-24, list_rows.sql 먼저)

-- ① 옮기기 — 한 번에(중간에 끊기면 하나도 안 바뀐다). 옛 값은 settings 'shoot_items_before_split' 에 그대로 남긴다
do $$
declare v jsonb; t timestamptz := date_trunc('milliseconds', clock_timestamp()); n int;
begin
  select value into v from public.settings where key = 'shoot_items' for update;
  if coalesce((v->>'split')::boolean, false) then raise notice '이미 옮겼어요'; return; end if;
  insert into public.settings (key, value, updated_at) values ('shoot_items_before_split', v, t)
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  if exists (select 1 from public.list_rows where list = 'shoot_items') then raise exception '전에 옮긴 줄이 남아 있어요 — 먼저 살펴보세요'; end if;
  insert into public.list_rows (list, id, pos, value, updated_at)
    select 'shoot_items', x->>'id', o, x, t from jsonb_array_elements(v->'items') with ordinality z(x, o);
  get diagnostics n = row_count;
  if n <> jsonb_array_length(v->'items') then raise exception '개수가 달라요 %', n; end if;
  update public.settings set value = jsonb_build_object('split', true, 'gen', 'g' || (extract(epoch from t) * 1000)::bigint, 'tags', '[]'::jsonb), updated_at = t where key = 'shoot_items';
end $$;

-- ② 되돌리기 — 지금까지 고친 것 그대로 옛 방식 한 덩어리로 (앱·PC 코드는 둘 다 알아서 안 고쳐도 된다)
-- begin;
-- set local poclo.unsplit = 'on';
-- update public.settings set updated_at = date_trunc('milliseconds', clock_timestamp()),
--   value = jsonb_build_object('items', (select jsonb_agg(value order by pos) from public.list_rows where list = 'shoot_items' and not gone)) where key = 'shoot_items';
-- commit;
