-- ============================================================
-- CoTravel · 階段 1 Schema（建表 + RLS + RPC）
-- 對應 docs/03-資料模型.md。貼進 Supabase SQL Editor 整段執行即可。
-- 本檔可重跑（policy 先 drop、function 用 create or replace、表用 if not exists）。
-- ============================================================

-- ----------------------------------------------------------------
-- 1. 資料表（順序：被參照者在前，故 documents 置於 transports 之前，
--    讓 transports.document_id 可直接 inline 外鍵，免再 alter）
-- ----------------------------------------------------------------

-- 個人資料（對應 auth.users）
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz default now()
);

-- 旅程
create table if not exists trips (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  destination text,
  start_date date,
  end_date date,
  cover_image_url text,
  invite_code text unique,                -- 旅程層級邀請碼（階段 1 新增；由 create_trip 產生）
  dest_lat double precision,              -- 目的地座標（功能 3：地圖預設範圍退路；由地點搜尋帶入）
  dest_lng double precision,
  dest_place_id text,
  created_by uuid references auth.users(id),
  created_at timestamptz default now()
);
-- 既有資料庫自我修復：補上目的地座標欄（新裝者已由上方 inline 帶入；冪等可重跑）
alter table trips add column if not exists dest_lat double precision;
alter table trips add column if not exists dest_lng double precision;
alter table trips add column if not exists dest_place_id text;

-- 趟次成員（兩人共編的關鍵）
create table if not exists trip_members (
  trip_id uuid references trips(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  role text not null default 'member',    -- owner | member
  joined_at timestamptz default now(),
  primary key (trip_id, user_id)
);

-- 每一天
create table if not exists days (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  date date not null,
  day_index int not null,                 -- Day1=1, Day2=2...
  created_at timestamptz default now(),
  unique (trip_id, day_index)             -- 防併發重複建立（同趟同一天唯一）
);

-- 既有資料庫自我修復（新裝者已由上方 inline 帶入唯一鍵；此段讓 schema.sql 在舊庫重跑時，
-- 清掉因併發/StrictMode 重複建立的 day 列再補唯一鍵。皆冪等，可安全重跑）。
-- 1) 把指向「重複日」的 items 重新指到保留日（每組 trip_id+day_index 取最早建立者）
update items i
set day_id = k.keep_id
from (
  select id,
         first_value(id) over (partition by trip_id, day_index order by created_at, id) as keep_id
  from days
) k
where i.day_id = k.id and k.id <> k.keep_id;
-- 2) 刪除重複日（保留每組最早者）
delete from days d
using (
  select id,
         first_value(id) over (partition by trip_id, day_index order by created_at, id) as keep_id
  from days
) k
where d.id = k.id and k.id <> k.keep_id;
-- 3) 補唯一鍵（若尚未存在）
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'days_trip_id_day_index_key') then
    alter table days add constraint days_trip_id_day_index_key unique (trip_id, day_index);
  end if;
end $$;

-- 行程項目（定點 / 區域 / 書籤）
create table if not exists items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  day_id uuid references days(id) on delete set null,  -- null = 尚未排入（書籤）
  type text not null,                     -- point | area
  status text not null default 'scheduled', -- bookmark | scheduled
  name text not null,
  lat double precision,
  lng double precision,
  google_place_id text,
  photo_url text,
  scheduled_time time,
  time_slot text,
  radius_m int,
  is_bookmarked boolean not null default false,  -- 收藏旗標（功能 2：與 status/day_id 脫鉤，排入某天後仍可保留收藏）
  tags text[] not null default '{}',             -- 清單（功能 2：Google 地圖式；一個地點可在多個清單，取代舊單一 category）
  timezone text,                                 -- 該地點 IANA 時區（功能 5：由座標自動推得；通知換算用）
  alias text,                                    -- 自定義別名（顯示用；空則用 name）
  stay_minutes int,                              -- 停留分鐘（三時間：抵達=scheduled_time、離開=抵達+停留）
  departure_time time,                           -- 離開時間（三時間）
  opening_hours jsonb,                           -- 整週營業時間快照（Places API 抓；行程頁離線也能判斷公休/營業時間外）
  hours_fetched_at timestamptz,                  -- 上次抓營業時間的時刻（超過 7 天才重抓）
  lodging_auto boolean not null default false,   -- 住宿項目是否為自動產生的頭/尾（手動複製本=false，住宿編輯重產生時不刪）
  order_index int not null default 0,
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz default now()
);

-- 既有資料庫自我修復（功能 2）：補書籤旗標與多標籤欄，回填後移除舊單一 category。皆冪等可重跑。
alter table items add column if not exists is_bookmarked boolean not null default false;
alter table items add column if not exists tags text[] not null default '{}';
alter table items add column if not exists timezone text;  -- 功能 5：地點時區（由座標推得）
alter table items add column if not exists alias text;
alter table items add column if not exists stay_minutes int;
alter table items add column if not exists departure_time time;
-- 營業時間快照：判斷改在行程頁做（不再只靠詳情頁即時抓），離線與「看未來某天」都要能判斷
alter table items add column if not exists opening_hours jsonb;
alter table items add column if not exists hours_fetched_at timestamptz;
alter table items add column if not exists lodging_auto boolean not null default false;
do $$
begin
  -- 舊書籤（status='bookmark'）→ 標記為已收藏
  update items set is_bookmarked = true where status = 'bookmark' and is_bookmarked = false;
  -- 舊單一 category → tags 陣列（僅在欄位仍存在時），再 drop 掉 category
  if exists (
    select 1 from information_schema.columns
    where table_name = 'items' and column_name = 'category'
  ) then
    update items set tags = array[category]
      where category is not null and btrim(category) <> '' and tags = '{}';
    alter table items drop column category;
  end if;
end $$;

-- 區域內的候選店家（不排序）
create table if not exists area_candidates (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references items(id) on delete cascade,  -- 必為 type=area 的 item
  name text not null,
  lat double precision,
  lng double precision,
  google_place_id text,
  chosen boolean default false,
  notes text,
  created_at timestamptz default now()
);

-- 文件匣（中繼資料；實際檔案在 Storage）。連結改走多對多關聯表（document_items / document_transports），
-- 故此表不再有 linked_item_id 欄位。
create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  category text not null,                 -- flight | lodging | document | other
  kind text not null default 'file',      -- file（上傳檔案）| note（Markdown 備忘錄，功能 6）
  file_name text not null,                -- 檔案原始檔名；備忘錄則存標題
  storage_path text,                      -- 檔案的 Storage 路徑；備忘錄為 null
  content text,                           -- 備忘錄的 Markdown 內文（kind='note' 時）
  uploaded_by uuid references auth.users(id),
  created_at timestamptz default now()
);
-- 既有資料庫自我修復（功能 6）：補備忘錄欄位、並把 storage_path 放寬為可空。冪等可重跑。
alter table documents add column if not exists kind text not null default 'file';
alter table documents add column if not exists content text;
alter table documents alter column storage_path drop not null;

-- 相鄰項目間的交通。連結車票文件改走多對多關聯表（document_transports），故不再有 document_id 欄位。
create table if not exists transports (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  from_item_id uuid references items(id) on delete cascade,
  to_item_id uuid references items(id) on delete cascade,
  mode text not null,                     -- walk | transit | drive | bike | custom | flight
  duration_min int,
  distance_m int,
  custom_label text,                      -- 自定義時用：'新幹線' '包車'
  flight_no text,                         -- 航班編號（功能 5：mode='flight' 時，如 'BR198'）
  cost_text text,                         -- 費用顯示字串，如 '¥240'（幣別多樣，純顯示；階段 3 新增）
  route_polyline text,                    -- Google 路線編碼（可選快取，畫在主地圖）
  -- 航班/跨時區段的起訖當地時間（功能 5）：local 為無時區的當地牆鐘，tz 為各自 IANA 時區。
  -- 兩者 + tz 可算實際飛行時數，並為未來登機通知算出 UTC 時刻（見 src/lib/time.ts）。
  depart_local timestamp,
  depart_tz text,
  arrive_local timestamp,
  arrive_tz text,
  depart_terminal text,                   -- 出發航廈（航班）
  arrive_terminal text,                   -- 抵達航廈（航班）
  steps jsonb,                            -- 路線步驟摘要（多路線選定後存，顯示公車號/轉乘步驟）
  notes text,
  created_at timestamptz default now(),
  unique (from_item_id, to_item_id)       -- 一段交通一列（以相鄰對為鍵 upsert，防併發重複）
);
-- 既有資料庫自我修復（功能 5）：補航班跨時區起訖欄位與航班編號。冪等可重跑。
alter table transports add column if not exists depart_local timestamp;
alter table transports add column if not exists depart_tz text;
alter table transports add column if not exists arrive_local timestamp;
alter table transports add column if not exists arrive_tz text;
alter table transports add column if not exists flight_no text;
alter table transports add column if not exists depart_terminal text;
alter table transports add column if not exists arrive_terminal text;
alter table transports add column if not exists steps jsonb;

-- 文件 ↔ 行程項目 / 交通 的多對多連結（一項目/交通可連多文件，一文件可連多項目/交通）
create table if not exists document_items (
  document_id uuid references documents(id) on delete cascade,
  item_id uuid references items(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (document_id, item_id)
);
create table if not exists document_transports (
  document_id uuid references documents(id) on delete cascade,
  transport_id uuid references transports(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (document_id, transport_id)
);

-- 既有資料庫自我修復：把舊的單一連結欄位（documents.linked_item_id、transports.document_id）
-- 搬進多對多關聯表，再 drop 掉舊欄位。用欄位存在性 guard，可安全重跑（新裝者無此欄位、整段略過）。
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'documents' and column_name = 'linked_item_id'
  ) then
    insert into document_items (document_id, item_id)
      select id, linked_item_id from documents where linked_item_id is not null
      on conflict do nothing;
    alter table documents drop column linked_item_id;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_name = 'transports' and column_name = 'document_id'
  ) then
    insert into document_transports (document_id, transport_id)
      select document_id, id from transports where document_id is not null
      on conflict do nothing;
    alter table transports drop column document_id;
  end if;
end $$;

-- 既有資料庫自我修復（新裝者已由上方 inline 帶入；此段讓 schema.sql 在舊庫重跑時補上階段 3 的
-- cost_text 欄與 (from_item_id,to_item_id) 唯一鍵。皆冪等，可安全重跑）。
alter table transports add column if not exists cost_text text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transports_from_item_id_to_item_id_key') then
    alter table transports add constraint transports_from_item_id_to_item_id_key
      unique (from_item_id, to_item_id);
  end if;
end $$;

-- 住宿（比照航班：在文件→住宿新增；自動在對應日期頭尾建住宿項目，見 items.lodging_id）。
-- 置於 documents 之後，doc_id 才能 inline 外鍵到訂房單。
create table if not exists lodgings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  name text not null,                     -- 飯店名
  lat double precision,
  lng double precision,
  google_place_id text,
  timezone text,                          -- 由座標推得（住宿以日期為主，tz 備用）
  check_in date not null,                 -- 入住日
  check_out date not null,                -- 退房日
  doc_id uuid references documents(id) on delete set null,  -- 訂房單（選填）
  notes text,                             -- 訂房代號 / 房型…
  created_by uuid references auth.users(id),
  created_at timestamptz default now()
);
-- 自動產生的住宿項目掛在 lodgings 下，住宿刪除時連帶清掉。items 表先於 lodgings 建立，故以 alter 補欄。
alter table items add column if not exists lodging_id uuid references lodgings(id) on delete cascade;

-- 行李清單已升級為通用「清單」（checklists / checklist_items），見第 9 段。
-- 舊表 packing_items / packing_categories 由第 9 段遷移後刪除，故此處不再建立。

-- 改動紀錄（給「對方改動通知」用）
create table if not exists activity_log (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  user_id uuid references auth.users(id),
  action text not null,
  target_summary text,
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------
-- 2. 輔助函式（security definer：內部查表時繞過自身 RLS，避免遞迴）
--    set search_path 固定為 public，避免 search_path 被劫持。
-- ----------------------------------------------------------------

-- 目前使用者是否為某 trip 成員
create or replace function is_trip_member(p_trip_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from trip_members
    where trip_id = p_trip_id and user_id = auth.uid()
  );
$$;

-- 目前使用者是否為某 trip 的發起人（行李「發起人可代編旅伴清單」等權限用）
create or replace function is_trip_creator(p_trip_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from trips
    where id = p_trip_id and created_by = auth.uid()
  );
$$;

-- 目前使用者是否與 p_user 同屬某趟（給 profiles 互看頭像/暱稱用）
create or replace function is_co_member(p_user uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from trip_members m1
    join trip_members m2 on m1.trip_id = m2.trip_id
    where m1.user_id = auth.uid() and m2.user_id = p_user
  );
$$;

-- ----------------------------------------------------------------
-- 3. 新使用者自動建 profile（Email / Google 皆適用）
-- ----------------------------------------------------------------
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data->>'full_name',
      new.raw_user_meta_data->>'name',
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ----------------------------------------------------------------
-- 4. RPC：建立旅程 / 用邀請碼加入（security definer，原子且安全）
-- ----------------------------------------------------------------

-- 建立旅程：產生唯一 6 碼邀請碼 + 把自己加為 owner，一次原子完成。
-- 目的地座標（功能 3）由 client 的地點搜尋帶入；先 drop 舊 4 參數簽章避免多載歧義。
drop function if exists create_trip(text, text, date, date);
create or replace function create_trip(
  p_name text,
  p_destination text default null,
  p_start_date date default null,
  p_end_date date default null,
  p_dest_lat double precision default null,
  p_dest_lng double precision default null,
  p_dest_place_id text default null
)
returns trips
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- 去除易混淆字元 0O1IL
  v_code text;
  v_trip trips;
  i int;
begin
  if v_uid is null then
    raise exception '未登入，無法建立旅程';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception '旅程名稱不可為空';
  end if;

  -- 產生不重複的邀請碼（碰撞就重試）
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from trips where invite_code = v_code);
  end loop;

  insert into trips (name, destination, start_date, end_date, invite_code, dest_lat, dest_lng, dest_place_id, created_by)
  values (
    btrim(p_name),
    nullif(btrim(coalesce(p_destination, '')), ''),
    p_start_date,
    p_end_date,
    v_code,
    p_dest_lat,
    p_dest_lng,
    nullif(btrim(coalesce(p_dest_place_id, '')), ''),
    v_uid
  )
  returning * into v_trip;

  insert into trip_members (trip_id, user_id, role)
  values (v_trip.id, v_uid, 'owner');

  return v_trip;
end;
$$;

-- 用邀請碼加入旅程：驗證碼、防重複、限兩人上限
create or replace function join_trip_by_code(p_code text)
returns trips
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_trip trips;
  v_count int;
begin
  if v_uid is null then
    raise exception '未登入，無法加入旅程';
  end if;

  select * into v_trip from trips
  where invite_code = upper(btrim(coalesce(p_code, '')));

  if v_trip.id is null then
    raise exception '邀請碼無效';
  end if;

  if exists (select 1 from trip_members where trip_id = v_trip.id and user_id = v_uid) then
    raise exception '你已經在這趟旅程裡了';
  end if;

  select count(*) into v_count from trip_members where trip_id = v_trip.id;
  if v_count >= 2 then
    raise exception '這趟旅程已滿（限兩人共編）';
  end if;

  insert into trip_members (trip_id, user_id, role)
  values (v_trip.id, v_uid, 'member');

  return v_trip;
end;
$$;

-- 清單（tags）改名/合併：DB 端原子更新，避免兩人同時編輯時前端整包讀改寫互相覆蓋。
-- security invoker：沿用 items 的 RLS（限該趟成員可寫），毋須重驗成員身分。
-- 去重用 unnest with ordinality + min(ord) 保留首次出現順序（首個 tag 決定 marker 圖示，不可打亂）。
create or replace function rename_tag_across_trip(p_trip_id uuid, p_from text, p_to text)
returns void
language sql
security invoker
set search_path = public
as $$
  update items set tags = (
    select coalesce(array_agg(elem order by ord), '{}')
    from (
      select elem, min(ord) as ord
      from unnest(array_replace(tags, p_from, p_to)) with ordinality as u(elem, ord)
      group by elem
    ) dedup
  )
  where trip_id = p_trip_id and tags @> array[p_from];
$$;

-- 刪除清單：從所有含該 tag 的 items 移除（景點本身保留）
create or replace function delete_tag_across_trip(p_trip_id uuid, p_tag text)
returns void
language sql
security invoker
set search_path = public
as $$
  update items set tags = array_remove(tags, p_tag)
  where trip_id = p_trip_id and tags @> array[p_tag];
$$;

grant execute on function create_trip(text, text, date, date, double precision, double precision, text) to authenticated;
grant execute on function join_trip_by_code(text) to authenticated;
grant execute on function rename_tag_across_trip(uuid, text, text) to authenticated;
grant execute on function delete_tag_across_trip(uuid, text) to authenticated;

-- ----------------------------------------------------------------
-- 5. Row Level Security
-- ----------------------------------------------------------------
alter table profiles        enable row level security;
alter table trips           enable row level security;
alter table trip_members    enable row level security;
alter table days            enable row level security;
alter table items           enable row level security;
alter table area_candidates enable row level security;
alter table transports      enable row level security;
alter table lodgings        enable row level security;
alter table documents       enable row level security;
alter table document_items      enable row level security;
alter table document_transports enable row level security;
alter table activity_log    enable row level security;

-- profiles：本人或同趟夥伴可讀；本人可寫（夥伴資料唯讀）
drop policy if exists "read self or co-member profiles" on profiles;
create policy "read self or co-member profiles" on profiles
  for select using (id = auth.uid() or is_co_member(id));
drop policy if exists "insert own profile" on profiles;
create policy "insert own profile" on profiles
  for insert with check (id = auth.uid());
drop policy if exists "update own profile" on profiles;
create policy "update own profile" on profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- trips：成員可讀；建立者可改/刪。
-- 建立一律走 create_trip RPC（故不開放 client 直接 insert，避免產生無碼/無成員的孤兒旅程）
drop policy if exists "members read trips" on trips;
create policy "members read trips" on trips
  for select using (is_trip_member(id));
drop policy if exists "creator update trips" on trips;
create policy "creator update trips" on trips
  for update using (created_by = auth.uid()) with check (created_by = auth.uid());
drop policy if exists "creator delete trips" on trips;
create policy "creator delete trips" on trips
  for delete using (created_by = auth.uid());

-- trip_members：成員可讀成員名單；可移除自己（離開）。
-- 加入成員一律走 RPC（create_trip / join_trip_by_code），故不開放 client 直接 insert。
drop policy if exists "members read trip_members" on trip_members;
create policy "members read trip_members" on trip_members
  for select using (is_trip_member(trip_id));
drop policy if exists "leave own membership" on trip_members;
create policy "leave own membership" on trip_members
  for delete using (user_id = auth.uid());

-- 一般 trip 子表：成員可讀寫
drop policy if exists "members rw days" on days;
create policy "members rw days" on days
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

drop policy if exists "members rw items" on items;
create policy "members rw items" on items
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

drop policy if exists "members rw transports" on transports;
create policy "members rw transports" on transports
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

drop policy if exists "members rw lodgings" on lodgings;
create policy "members rw lodgings" on lodgings
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

drop policy if exists "members rw documents" on documents;
create policy "members rw documents" on documents
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

-- 多對多連結：成員可讀寫；with check 同時驗證 document 與 item/transport 都屬使用者所在 trip（防跨趟連結）
drop policy if exists "members rw document_items" on document_items;
create policy "members rw document_items" on document_items
  for all using (
    exists (select 1 from documents d where d.id = document_id and is_trip_member(d.trip_id))
  ) with check (
    exists (select 1 from documents d where d.id = document_id and is_trip_member(d.trip_id))
    and exists (select 1 from items i where i.id = item_id and is_trip_member(i.trip_id))
  );

drop policy if exists "members rw document_transports" on document_transports;
create policy "members rw document_transports" on document_transports
  for all using (
    exists (select 1 from documents d where d.id = document_id and is_trip_member(d.trip_id))
  ) with check (
    exists (select 1 from documents d where d.id = document_id and is_trip_member(d.trip_id))
    and exists (select 1 from transports t where t.id = transport_id and is_trip_member(t.trip_id))
  );

-- area_candidates：無 trip_id，透過 item_id join 回 items 判斷成員
drop policy if exists "members rw area_candidates" on area_candidates;
create policy "members rw area_candidates" on area_candidates
  for all using (
    exists (select 1 from items i where i.id = area_candidates.item_id and is_trip_member(i.trip_id))
  ) with check (
    exists (select 1 from items i where i.id = area_candidates.item_id and is_trip_member(i.trip_id))
  );

-- 清單（checklists / checklist_items）的 RLS 見第 9 段（與建表同段，便於整段理解）。

-- activity_log：成員可讀；只能以自己名義寫入
drop policy if exists "members read activity" on activity_log;
create policy "members read activity" on activity_log
  for select using (is_trip_member(trip_id));
drop policy if exists "members insert activity" on activity_log;
create policy "members insert activity" on activity_log
  for insert with check (is_trip_member(trip_id) and user_id = auth.uid());

-- ----------------------------------------------------------------
-- 6. Storage：文件匣 bucket + RLS（階段 4）
--    檔案一律透過 src/lib/storage/ 抽象層存取；路徑慣例 <trip_id>/<uuid>/<檔名>，
--    首段即 trip_id，storage policy 據此判斷成員（重用 is_trip_member）。bucket 為 private。
-- ----------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

-- bucket=documents 時，依路徑首段 trip_id 判斷是否為該趟成員（讀/寫/刪皆同條件）
drop policy if exists "trip members read documents files" on storage.objects;
create policy "trip members read documents files" on storage.objects
  for select using (
    bucket_id = 'documents'
    and is_trip_member(((storage.foldername(name))[1])::uuid)
  );
drop policy if exists "trip members insert documents files" on storage.objects;
create policy "trip members insert documents files" on storage.objects
  for insert with check (
    bucket_id = 'documents'
    and is_trip_member(((storage.foldername(name))[1])::uuid)
  );
drop policy if exists "trip members delete documents files" on storage.objects;
create policy "trip members delete documents files" on storage.objects
  for delete using (
    bucket_id = 'documents'
    and is_trip_member(((storage.foldername(name))[1])::uuid)
  );

-- ----------------------------------------------------------------
-- 7. Realtime publication（階段 6）：把需要即時同步的表加進 supabase_realtime。
--    冪等：publication 不存在先建；已在 publication 內的表跳過，可整段重跑。
--    注意：Realtime 的 DELETE 事件不套 RLS、也不吃 filter（官方行為），
--    故前端一律「收到事件 → 依 tripId refetch」，絕不直接使用事件 payload。
-- ----------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['items','area_candidates','transports','lodgings','documents','activity_log'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------
-- 8. 景點清單 metadata（bookmark_lists）＋ 行李分類（packing_categories）
--    清單仍以 items.tags[] 的「名稱」保留多清單歸屬與既有邏輯；本表以 (trip_id, name)
--    為鍵掛 icon/顏色，供地圖 marker 用。行李分類「各自管理」（owner_user_id 區分），
--    packing_items 由 category 文字改 FK category_id。全段冪等可重跑。
-- ----------------------------------------------------------------

-- 8a. 景點清單 metadata（名稱即 join 鍵；rename/刪除時連同 items.tags 一起改）
create table if not exists bookmark_lists (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  name text not null,                     -- 對應 items.tags 內的清單名
  icon text not null default 'heart',     -- 取自前端 Icon 集的精選子集（預設愛心＝沿用原書籤外觀）
  color text not null default '#f08fb0',  -- 預設粉（沿用原書籤愛心色）
  sort_order int not null default 0,
  created_at timestamptz default now(),
  unique (trip_id, name)
);
alter table bookmark_lists enable row level security;
drop policy if exists "members rw bookmark_lists" on bookmark_lists;
create policy "members rw bookmark_lists" on bookmark_lists
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

-- 由既有 items.tags 種子化清單 metadata（出現過的清單名給預設 icon/色；已存在則略過）
insert into bookmark_lists (trip_id, name)
select distinct i.trip_id, tag
from items i, unnest(i.tags) as tag
where tag is not null and length(trim(tag)) > 0
on conflict (trip_id, name) do nothing;

-- 8b.（已移除）行李分類 packing_categories：行李清單已升級為通用清單，見第 9 段。

-- 8c. 景點清單 metadata 加進 Realtime publication（冪等）
do $$
declare t text;
begin
  foreach t in array array['bookmark_lists'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- 8d. 住宿照片：飯店搜尋時抓到的照片，同步到行程地標（機場/飯店地標不再沒縮圖）。冪等。
alter table lodgings add column if not exists photo_url text;

-- ----------------------------------------------------------------
-- 8e. 文件 ↔ 住宿 的多對多連結（document_lodgings）。
--     住宿改入住/退房日會刪除重建住宿項目（items），連結若掛在 item 會被 cascade 清掉；
--     故掛在 lodging 層。行程的住宿項目改以 lodging_id 動態查此表，
--     後續新增並連到該住宿的文件會自動出現在已排好的住宿日（使用者需求）。
--     置於檔尾：lodgings 與 documents 此時皆已建立。全段冪等可重跑。
-- ----------------------------------------------------------------
create table if not exists document_lodgings (
  document_id uuid references documents(id) on delete cascade,
  lodging_id  uuid references lodgings(id)  on delete cascade,
  created_at  timestamptz default now(),
  primary key (document_id, lodging_id)
);
alter table document_lodgings enable row level security;

-- RLS 比照 document_items：經 documents.trip_id 與 lodgings.trip_id 雙重驗證成員（防跨趟連結）
drop policy if exists "members rw document_lodgings" on document_lodgings;
create policy "members rw document_lodgings" on document_lodgings
  for all using (
    exists (select 1 from documents d where d.id = document_id and is_trip_member(d.trip_id))
  ) with check (
    exists (select 1 from documents d where d.id = document_id and is_trip_member(d.trip_id))
    and exists (select 1 from lodgings l where l.id = lodging_id and is_trip_member(l.trip_id))
  );

-- 既有資料自我修復：把舊的單一訂房單欄位 lodgings.doc_id 帶進多對多表（doc_id 仍保留為主訂房單）
insert into document_lodgings (document_id, lodging_id)
  select doc_id, id from lodgings where doc_id is not null
  on conflict do nothing;

-- ----------------------------------------------------------------
-- 9. 提醒與推播（Web Push 通知功能）
-- ----------------------------------------------------------------

-- 9a. 提醒（掛在行程項目/交通/住宿上；fire_at 為 UTC 觸發時刻）
create table if not exists reminders (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  target_type text not null,                -- 'item' | 'transport' | 'lodging'
  target_id uuid not null,                  -- items.id / transports.id / lodgings.id
  target_name text not null,                -- 顯示用快照（避免反查）
  template text not null default 'custom',  -- 'restaurant' | 'checkin' | 'boarding' | 'checkout' | 'custom'
  message text,                             -- 自訂提醒訊息（選填）
  fire_at timestamptz not null,             -- UTC 觸發時刻（由 toInstantUTC 算出）
  offset_minutes int not null default 0,    -- 提前幾分鐘（UI 顯示/重算用）
  fired boolean not null default false,     -- Edge Function 觸發後標 true
  created_by uuid references auth.users(id),
  created_at timestamptz default now()
);
alter table reminders enable row level security;
drop policy if exists "members rw reminders" on reminders;
create policy "members rw reminders" on reminders
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

-- 9b. 推播訂閱（每人每裝置一筆；Edge Function 用 service_role key 讀，不受 RLS 限制）
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  endpoint text not null,                   -- PushSubscription.endpoint（唯一識別裝置）
  keys_p256dh text not null,                -- PushSubscription.keys.p256dh
  keys_auth text not null,                  -- PushSubscription.keys.auth
  created_at timestamptz default now(),
  unique (user_id, endpoint)
);
alter table push_subscriptions enable row level security;
drop policy if exists "own subscriptions rw" on push_subscriptions;
create policy "own subscriptions rw" on push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 9c. reminders 加進 Realtime publication（夥伴即時看到對方設的提醒）
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reminders'
  ) then
    alter publication supabase_realtime add table public.reminders;
  end if;
end $$;

-- ----------------------------------------------------------------
-- 9. 清單（checklists / checklist_items）：行李清單升級為通用清單
--    （行李、伴手禮、必完成…；可勾選項目＋小標題＋一層縮排）。
--    不取名 lists 是為了避開景點清單（bookmark_lists）造成的語意混淆。
--    權限：一律「雙方共同編輯」——RLS 只看成員身分，不做 owner 限制。
--    全段冪等：建表 if not exists、policy 先 drop、遷移以 to_regclass 判斷舊表是否還在。
-- ----------------------------------------------------------------

create table if not exists checklists (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references trips(id) on delete cascade,
  title text not null,
  sort_order int not null default 0,
  created_by uuid references auth.users(id),
  created_at timestamptz default now()
);

-- 9a. Google Keep 化追加欄位：可上色、可釘選、可封存。
--     既有列自動成為「未釘選、未封存、白底」，無需資料遷移。
alter table checklists add column if not exists color text;                        -- null=預設白底，其餘存 hex（色票見前端 lib/cardColors）
alter table checklists add column if not exists is_pinned boolean not null default false;
alter table checklists add column if not exists is_archived boolean not null default false;

-- 9a-2. 純文字型（kind='note' + body）已取消——文件匣的備忘錄已涵蓋這個需求，不必兩套。
--       曾跑過含該欄位的版本：先把 note 的內文逐行轉成可勾選項目（不靜默丟內容），再移除兩欄。
--       沒跑過的環境欄位本就不存在，整段自動略過。冪等，可重跑。
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'checklists' and column_name = 'kind'
  ) then
    execute $mig$
      insert into checklist_items (checklist_id, trip_id, kind, text, sort_order)
      select c.id, c.trip_id, 'item', btrim(l.value), l.ord - 1
      from checklists c
      cross join lateral unnest(string_to_array(coalesce(c.body, ''), E'\n'))
        with ordinality as l(value, ord)
      where c.kind = 'note' and btrim(l.value) <> ''
    $mig$;
  end if;
end $$;
alter table checklists drop column if exists kind;
alter table checklists drop column if exists body;

create table if not exists checklist_items (
  id uuid primary key default gen_random_uuid(),
  checklist_id uuid references checklists(id) on delete cascade,
  trip_id uuid references trips(id) on delete cascade,  -- RLS 直接判成員，免 join checklists
  kind text not null default 'item',      -- item（可勾選）| heading（小標題）
  text text not null,
  indent int not null default 0,          -- 0 | 1（僅 kind='item' 使用；一層）
  is_checked boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz default now()
);
create index if not exists checklist_items_list_idx on checklist_items (checklist_id, sort_order);

alter table checklists enable row level security;
alter table checklist_items enable row level security;
drop policy if exists "members rw checklists" on checklists;
create policy "members rw checklists" on checklists
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));
drop policy if exists "members rw checklist_items" on checklist_items;
create policy "members rw checklist_items" on checklist_items
  for all using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

-- 9b. 加進 Realtime publication（冪等）
do $$
declare t text;
begin
  foreach t in array array['checklists','checklist_items'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- 9c. 舊行李清單（packing_items / packing_categories）→ 清單，成功後刪除舊表。
--     每個 (trip, owner) 轉成一張「○○的行李」清單；分類轉為 heading 列、項目保留勾選狀態。
--     筆數不符即 raise（整段 rollback），寧可整批失敗也不要靜默漏轉。
do $$
declare
  v_old int;
  v_new int;
  v_lists uuid[] := '{}';
  v_list uuid;
  v_ord int;
  r record;
  c record;
  it record;
begin
  -- 舊表已刪＝已遷移過，整段略過（本段可安全重跑）
  if to_regclass('public.packing_items') is null then
    return;
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'packing_items' and column_name = 'category_id'
  ) then
    raise exception 'packing_items 缺 category_id 欄：請先跑前一版 schema.sql 完成分類遷移，再執行本版';
  end if;

  select count(*) into v_old from packing_items;

  for r in
    select o.trip_id,
           o.owner_user_id,
           coalesce(nullif(btrim(p.display_name), ''), '旅伴') as who
    from (
      select distinct trip_id, owner_user_id from packing_items
      union
      select distinct trip_id, owner_user_id from packing_categories
    ) o
    left join profiles p on p.id = o.owner_user_id
    order by o.trip_id, o.owner_user_id
  loop
    insert into checklists (trip_id, title, sort_order, created_by)
    values (
      r.trip_id,
      r.who || '的行李',
      coalesce((select max(sort_order) + 1 from checklists where trip_id = r.trip_id), 0),
      r.owner_user_id
    )
    returning id into v_list;
    v_lists := v_lists || v_list;
    v_ord := 0;

    -- 依分類順序：非空分類才產 heading，其下項目依建立時間
    for c in
      select id, name from packing_categories
      where trip_id = r.trip_id and owner_user_id = r.owner_user_id
      order by sort_order, created_at
    loop
      if exists (
        select 1 from packing_items pi
        where pi.trip_id = r.trip_id and pi.owner_user_id = r.owner_user_id and pi.category_id = c.id
      ) then
        insert into checklist_items (checklist_id, trip_id, kind, text, sort_order)
        values (v_list, r.trip_id, 'heading', c.name, v_ord);
        v_ord := v_ord + 1;
        for it in
          select name, is_packed from packing_items
          where trip_id = r.trip_id and owner_user_id = r.owner_user_id and category_id = c.id
          order by created_at
        loop
          insert into checklist_items (checklist_id, trip_id, kind, text, is_checked, sort_order)
          values (v_list, r.trip_id, 'item', it.name, coalesce(it.is_packed, false), v_ord);
          v_ord := v_ord + 1;
        end loop;
      end if;
    end loop;

    -- 未分類殿後（沒被上面分類迴圈收走的所有項目）
    if exists (
      select 1 from packing_items pi
      where pi.trip_id = r.trip_id and pi.owner_user_id = r.owner_user_id
        -- 「未被上面分類迴圈收走的」＝ category_id 為 null、指向已刪分類、或分類不屬於本人本趟。
        -- 用補集而非「分類不存在」，兩個分支才是完整分割，不會有項目兩邊都漏掉導致整批 rollback。
        and not exists (
          select 1 from packing_categories pc
          where pc.id = pi.category_id
            and pc.trip_id = r.trip_id and pc.owner_user_id = r.owner_user_id
        )
    ) then
      insert into checklist_items (checklist_id, trip_id, kind, text, sort_order)
      values (v_list, r.trip_id, 'heading', '未分類', v_ord);
      v_ord := v_ord + 1;
      for it in
        select name, is_packed from packing_items pi
        where pi.trip_id = r.trip_id and pi.owner_user_id = r.owner_user_id
          and not exists (
            select 1 from packing_categories pc
            where pc.id = pi.category_id
              and pc.trip_id = r.trip_id and pc.owner_user_id = r.owner_user_id
          )
        order by created_at
      loop
        insert into checklist_items (checklist_id, trip_id, kind, text, is_checked, sort_order)
        values (v_list, r.trip_id, 'item', it.name, coalesce(it.is_packed, false), v_ord);
        v_ord := v_ord + 1;
      end loop;
    end if;
  end loop;

  select count(*) into v_new
  from checklist_items
  where kind = 'item' and checklist_id = any(v_lists);

  if v_new <> v_old then
    raise exception '行李遷移筆數不符（原 % 筆、轉出 % 筆），已全部回復', v_old, v_new;
  end if;

  drop table packing_items;
  drop table packing_categories;
end $$;

-- ============================================================
-- 10. 書籤整併＋地點類型（2026-12；冪等可重跑）
--   ① 已排入行程的地點一律也在書籤（住宿項目除外，免得同一間飯店重複）。
--      新建項目由前端 addItem 預設 is_bookmarked=true，這裡只補舊資料。
--   ② place_category：Google primaryType 對照出的類型（airport/station/food/cafe/sight/
--      shopping/lodging/other，見前端 lib/placeCategory）；null＝尚未辨識，由地圖分頁背景補抓。
-- ============================================================
alter table items add column if not exists place_category text;

update items set is_bookmarked = true
where day_id is not null and lodging_id is null and is_bookmarked = false;

update items set place_category = 'lodging'
where lodging_id is not null and place_category is null;

-- ============================================================
-- 11. 清單拆行／併行改單一交易（2026-12；冪等可重跑）
--   原本前端分兩步寫（拆行：改原列→新增下一列；併行：刪本列→改上一列），
--   第二步失敗時重讀只剩一半的字。改成一個函式內完成，要嘛全成、要嘛全不變。
--   security invoker：沿用 checklist_items 的 RLS（限該趟成員）。
-- ============================================================
create or replace function split_checklist_item(
  p_item uuid, p_before text, p_new_id uuid, p_after text, p_indent int
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_list uuid;
  v_trip uuid;
  v_pos int;
begin
  -- 重試時新列已存在（上次其實成功、只是回應沒收到）→ 只校正原列文字，不再插一列
  if exists (select 1 from checklist_items where id = p_new_id) then
    update checklist_items set text = p_before where id = p_item;
    return;
  end if;

  select checklist_id, trip_id into v_list, v_trip from checklist_items where id = p_item;
  if v_list is null then
    raise exception '這一列已不存在，無法換行';
  end if;

  -- 依目前順序重新編號，原列之後的全部往後挪一格，新列插在原列正後方
  with ordered as (
    select id, (row_number() over (order by sort_order, created_at, id))::int - 1 as pos
    from checklist_items where checklist_id = v_list
  )
  select pos into v_pos from ordered where id = p_item;

  with ordered as (
    select id, (row_number() over (order by sort_order, created_at, id))::int - 1 as pos
    from checklist_items where checklist_id = v_list
  )
  update checklist_items c
  set sort_order = case when o.pos > v_pos then o.pos + 1 else o.pos end
  from ordered o where c.id = o.id;

  update checklist_items set text = p_before where id = p_item;

  insert into checklist_items (id, checklist_id, trip_id, kind, text, indent, sort_order)
  values (p_new_id, v_list, v_trip, 'item', p_after, p_indent, v_pos + 1);
end $$;

create or replace function merge_checklist_item(p_item uuid, p_prev uuid, p_merged text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  update checklist_items set text = p_merged where id = p_prev;
  if not found then
    raise exception '上一列已不存在，無法合併';
  end if;
  -- 本列已不在（重試、或對方先刪了）不算錯：合併後的字已寫進上一列
  delete from checklist_items where id = p_item;
end $$;

grant execute on function split_checklist_item(uuid, text, uuid, text, int) to authenticated;
grant execute on function merge_checklist_item(uuid, uuid, text) to authenticated;

-- ============================================================
-- 12. 航班訂位代號（2026-12；冪等可重跑）
--   一個航班可有多個代號（兩人分開訂），同一代號也可出現在多個航班（來回、轉機）。
--   元素 { code, who }：who = 'both'（兩人共用）或成員 user_id。
--   RLS 沿用 transports 的 "members rw transports"；realtime publication 已含 transports。
-- ============================================================
alter table transports add column if not exists booking_refs jsonb not null default '[]'::jsonb;

-- 舊資料：備註「只有一串 5–8 碼、含英文字母的英數字」的航班，視為訂位代號搬過去並清空備註。
-- 只在 booking_refs 仍為空時搬，重跑不會重複；其他備註（含多個代號或說明文字）不動。
update transports
set booking_refs = jsonb_build_array(jsonb_build_object('code', upper(btrim(notes)), 'who', 'both')),
    notes = null
where mode = 'flight'
  and booking_refs = '[]'::jsonb
  and btrim(notes) ~ '^[A-Za-z0-9]{5,8}$'
  and btrim(notes) ~ '[A-Za-z]';

-- ============================================================
-- 13. 旅伴名額與顯示名稱（2026-12；冪等可重跑）
--   每趟固定兩個名額，各有自訂顯示名稱（全 App 在這趟旅程內都用它）；
--   旅伴還沒加入時名額先空著（user_id null），加入後自己選是哪一個（claim_trip_person）。
--   權限：成員可讀、可改名稱（兩人都能改兩個名字）；名額的增刪與 user_id 只能經觸發器／RPC，
--   用欄位層級授權擋掉直接改 user_id，避免有人把名額指到別人。
-- ============================================================
create table if not exists trip_people (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  user_id uuid references auth.users(id) on delete set null,
  sort int not null,
  created_at timestamptz default now(),
  unique (trip_id, sort),
  unique (trip_id, user_id)
);

alter table trip_people enable row level security;
drop policy if exists "members read trip_people" on trip_people;
create policy "members read trip_people" on trip_people
  for select using (is_trip_member(trip_id));
drop policy if exists "members rename trip_people" on trip_people;
create policy "members rename trip_people" on trip_people
  for update using (is_trip_member(trip_id)) with check (is_trip_member(trip_id));

revoke insert, update, delete on trip_people from anon, authenticated;
grant select on trip_people to authenticated;
grant update (name) on trip_people to authenticated;

-- 新成員加入：旅程還沒有名額（剛建立）→ 建兩個名額，建立者佔第一個；
-- 已有名額（旅伴用邀請碼加入）→ 不動，由加入者自己選（claim_trip_person）
create or replace function ensure_trip_people()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from trip_people where trip_id = new.trip_id) then
    insert into trip_people (trip_id, name, user_id, sort)
    values (
      new.trip_id,
      coalesce((select nullif(btrim(display_name), '') from profiles where id = new.user_id), '我'),
      new.user_id,
      0
    );
    insert into trip_people (trip_id, name, user_id, sort) values (new.trip_id, '旅伴', null, 1);
  end if;
  return new;
end $$;

drop trigger if exists trip_members_ensure_people on trip_members;
create trigger trip_members_ensure_people
  after insert on trip_members
  for each row execute function ensure_trip_people();

-- 成員離開旅程：讓出名額（名稱保留，之後的人可以再選）
create or replace function release_trip_person()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update trip_people set user_id = null where trip_id = old.trip_id and user_id = old.user_id;
  return old;
end $$;

drop trigger if exists trip_members_release_person on trip_members;
create trigger trip_members_release_person
  after delete on trip_members
  for each row execute function release_trip_person();

-- 加入者選自己是哪個名額（可順便改名）；只能選空的或自己原本的，選新的會讓出舊的
create or replace function claim_trip_person(p_person uuid, p_name text default null)
returns trip_people
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row trip_people;
begin
  if v_uid is null then
    raise exception '未登入';
  end if;
  select * into v_row from trip_people where id = p_person;
  if v_row.id is null then
    raise exception '找不到這個名稱';
  end if;
  if not is_trip_member(v_row.trip_id) then
    raise exception '你不是這趟旅程的成員';
  end if;
  if v_row.user_id is not null and v_row.user_id <> v_uid then
    raise exception '這個名稱已經有人選了';
  end if;
  update trip_people set user_id = null
  where trip_id = v_row.trip_id and user_id = v_uid and id <> p_person;
  update trip_people
  set user_id = v_uid, name = coalesce(nullif(btrim(p_name), ''), name)
  where id = p_person
  returning * into v_row;
  return v_row;
end $$;

grant execute on function claim_trip_person(uuid, text) to authenticated;

-- 既有旅程補名額：成員各一個（建立者在前），名稱取帳號暱稱；只有一人的旅程補一個空的「旅伴」
insert into trip_people (trip_id, name, user_id, sort)
select m.trip_id,
       coalesce(nullif(btrim(p.display_name), ''), '旅伴'),
       m.user_id,
       (row_number() over (partition by m.trip_id order by (m.role = 'owner') desc, m.joined_at))::int - 1
from trip_members m
left join profiles p on p.id = m.user_id
where not exists (select 1 from trip_people tp where tp.trip_id = m.trip_id);

insert into trip_people (trip_id, name, user_id, sort)
select t.id, '旅伴', null, 1
from trips t
where (select count(*) from trip_people tp where tp.trip_id = t.id) = 1;

-- 訂位代號的「誰的」從 user_id 改指名額 id（已是名額 id 或 'both' 的不變，可重跑）
update transports t
set booking_refs = (
  select coalesce(jsonb_agg(
           case
             when p.id is not null then jsonb_set(r.elem, '{who}', to_jsonb(p.id::text))
             else r.elem
           end
           order by r.ord), '[]'::jsonb)
  from jsonb_array_elements(t.booking_refs) with ordinality as r(elem, ord)
  left join trip_people p on p.trip_id = t.trip_id and p.user_id::text = r.elem ->> 'who'
)
where t.mode = 'flight' and t.booking_refs <> '[]'::jsonb;

-- 即時同步：對方改名稱、旅伴選了名額，這邊立刻更新
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_people'
  ) then
    alter publication supabase_realtime add table public.trip_people;
  end if;
end $$;

-- ============================================================
-- 14. 空白清單的受保護清理（2026-12；冪等可重跑）
--   新建清單沒寫東西就離開會自動丟棄。原本由前端判斷「空白」後刪除，旅伴剛好同時寫入標題或第一項時，
--   前端看到的是舊畫面，刪除會連帶刪掉對方的內容（checklist_items 是 on delete cascade）。
--   改由資料庫在同一交易內：先鎖住該清單列，再確認標題與所有項目仍是空白才刪。
--   鎖住後，對方新增項目（外鍵要對清單列取 key share 鎖）與改標題都得等這裡結束，不會在檢查與刪除之間插進來。
--   security invoker：照 checklists 既有 RLS，只有該趟成員刪得到。
-- ============================================================
create or replace function delete_checklist_if_blank(p_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  perform 1 from checklists where id = p_id for update;
  if not found then
    return false;
  end if;
  delete from checklists c
  where c.id = p_id
    and btrim(coalesce(c.title, '')) = ''
    and not exists (
      select 1 from checklist_items i
      where i.checklist_id = p_id and btrim(coalesce(i.text, '')) <> ''
    );
  return found;
end $$;

grant execute on function delete_checklist_if_blank(uuid) to authenticated;

-- ============================================================
-- 15. 提醒跟著行程走、整天排序一次寫完（2026-12-22；冪等可重跑）
--   先跑這段，再部署 Edge Function check-reminders（函式會用到下面的新欄位）。
--   做在資料庫端而不是前端：改時間、換天、航班改期、旅程改期、刪除散在很多入口，
--   旅伴手機上的舊版 App 也會改，只有放這裡才不會漏。
-- ============================================================

-- 15a. 新欄位
alter table reminders add column if not exists suspended boolean not null default false;  -- 對象目前沒有時間（移回書籤、清掉時間）→ 暫停，排回去自動恢復
alter table reminders add column if not exists attempts int not null default 0;           -- 已嘗試發送次數
alter table reminders add column if not exists sent_to uuid[] not null default '{}';      -- 已送達的 push_subscriptions.id（重試時跳過，不重複響）
alter table reminders add column if not exists delivery_status text;                      -- null 未發 | sent | failed | no_device
create index if not exists reminders_target_idx on reminders (target_type, target_id);

-- 15b. 依事件的新時間重算「提前 N 分鐘」的提醒。
--   offset_minutes = 0 是使用者指定的絕對時刻，不跟著動。
--   已通知過、但事件延到未來的，重新啟用（航班延後一天，劃位提醒要再響一次）。
create or replace function sync_reminders_for(p_type text, p_id uuid, p_base timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_base is null then
    update reminders set suspended = true
    where target_type = p_type and target_id = p_id
      and offset_minutes > 0 and not fired and not suspended;
    return;
  end if;
  update reminders r
  set fire_at = p_base - make_interval(mins => r.offset_minutes),
      suspended = false,
      -- 新的響鈴時刻已過：事件還沒到就立刻補通知；事件本身也過了就不必再響
      fired = case
        when p_base - make_interval(mins => r.offset_minutes) > now() then false
        else r.fired or p_base <= now()
      end,
      attempts = 0,
      sent_to = '{}',
      delivery_status = null
  where r.target_type = p_type and r.target_id = p_id
    and r.offset_minutes > 0
    and (r.suspended or r.fire_at is distinct from p_base - make_interval(mins => r.offset_minutes));
end $$;

-- 地點的事件時刻＝當天日期＋抵達時間（該地時區）；缺任一個就沒有時刻
create or replace function item_event_at(p_day uuid, p_time time, p_tz text)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select case when p_time is null or p_tz is null then null else (d.date + p_time) at time zone p_tz end
  from days d where d.id = p_day;
$$;

create or replace function reminders_follow_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.day_id is distinct from old.day_id
     or new.scheduled_time is distinct from old.scheduled_time
     or new.timezone is distinct from old.timezone then
    -- 沒存時區的舊資料算不出時刻，但還排著時間：維持原提醒，不可誤判成「沒有時間」而停掉
    if not (new.timezone is null and new.day_id is not null and new.scheduled_time is not null) then
      perform sync_reminders_for('item', new.id, item_event_at(new.day_id, new.scheduled_time, new.timezone));
    end if;
  end if;
  return null;
end $$;

create or replace function reminders_follow_day()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform sync_reminders_for('item', i.id, item_event_at(i.day_id, i.scheduled_time, i.timezone))
  from items i
  where i.day_id = new.id and i.scheduled_time is not null and i.timezone is not null;
  return null;
end $$;

create or replace function reminders_follow_transport()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.depart_local is distinct from old.depart_local or new.depart_tz is distinct from old.depart_tz then
    perform sync_reminders_for('transport', new.id, new.depart_local at time zone new.depart_tz);
  end if;
  return null;
end $$;

-- 對象刪掉（含連帶刪除）就一起刪提醒；target_id 指向三種表，無法用外鍵
create or replace function reminders_drop_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from reminders where target_type = tg_argv[0] and target_id = old.id;
  return null;
end $$;

drop trigger if exists items_reminders_follow on items;
create trigger items_reminders_follow
  after update of day_id, scheduled_time, timezone on items
  for each row execute function reminders_follow_item();
drop trigger if exists days_reminders_follow on days;
create trigger days_reminders_follow
  after update of date on days
  for each row when (new.date is distinct from old.date) execute function reminders_follow_day();
drop trigger if exists transports_reminders_follow on transports;
create trigger transports_reminders_follow
  after update of depart_local, depart_tz on transports
  for each row execute function reminders_follow_transport();
drop trigger if exists items_reminders_drop on items;
create trigger items_reminders_drop
  after delete on items for each row execute function reminders_drop_target('item');
drop trigger if exists transports_reminders_drop on transports;
create trigger transports_reminders_drop
  after delete on transports for each row execute function reminders_drop_target('transport');
drop trigger if exists lodgings_reminders_drop on lodgings;
create trigger lodgings_reminders_drop
  after delete on lodgings for each row execute function reminders_drop_target('lodging');

-- 這些繞過 RLS，只給觸發器用，不可讓前端直接呼叫
revoke execute on function sync_reminders_for(text, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function item_event_at(uuid, time, text) from public, anon, authenticated;

-- 15c. 既有資料校正：清掉對象已不存在的提醒；還沒響的依目前行程重算
delete from reminders r
where (r.target_type = 'item' and not exists (select 1 from items i where i.id = r.target_id))
   or (r.target_type = 'transport' and not exists (select 1 from transports t where t.id = r.target_id))
   or (r.target_type = 'lodging' and not exists (select 1 from lodgings l where l.id = r.target_id));

select sync_reminders_for('item', i.id, item_event_at(i.day_id, i.scheduled_time, i.timezone))
from items i
where exists (select 1 from reminders r where r.target_type = 'item' and r.target_id = i.id and not r.fired)
  and not (i.timezone is null and i.day_id is not null and i.scheduled_time is not null);

select sync_reminders_for('transport', t.id, t.depart_local at time zone t.depart_tz)
from transports t
where exists (select 1 from reminders r where r.target_type = 'transport' and r.target_id = t.id and not r.fired);

-- 15d. 整天排序一次寫完：原本逐筆更新，中途斷線會留下一半新、一半舊的順序。
--   旅伴同時加進這天的地點不在 p_ids 裡，依原順序接在後面，不會被漏掉。
--   security invoker：照 items 既有 RLS，只有該趟成員改得到。
create or replace function reorder_day_items(p_day uuid, p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- 固定依 id 上鎖，兩人同時排序時不會互相卡死
  perform 1 from items where day_id = p_day order by id for update;
  update items i
  set order_index = x.ord
  from (
    select id,
           (row_number() over (order by array_position(p_ids, id) nulls last, order_index, created_at) - 1)::int as ord
    from items where day_id = p_day
  ) x
  where i.id = x.id and i.order_index is distinct from x.ord;
end $$;
grant execute on function reorder_day_items(uuid, uuid[]) to authenticated;

-- 15e. 旅程本體與每日日期加入即時同步：旅伴改名稱、改日期時這邊立刻更新
do $$
declare t text;
begin
  foreach t in array array['trips','days'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
