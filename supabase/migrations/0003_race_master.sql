-- JRA公式サイトから取り込んだ、全ユーザー共通のレース情報。
-- 書き込みは取り込み処理(service role。RLSを通らない)だけが行い、ログイン中のユーザー(ゲスト含む)は読み取りのみ。
-- ユーザーが「レースを選ぶ」と races 行が master_race_id 付きで作られ、
-- 結果が確定すると apply_official_results がそのユーザーの results を自動で作る。

-- ---------------------------------------------------------------------------
-- 共通テーブル
-- ---------------------------------------------------------------------------

create table public.race_master (
  id uuid primary key default gen_random_uuid(),
  track text not null check (track in ('札幌','函館','福島','新潟','東京','中山','中京','京都','阪神','小倉')),
  date date not null,
  race_no integer not null check (race_no between 1 and 12),
  kai integer not null,   -- 回次(例: 5回中山 の 5)
  nichi integer not null, -- 日次(例: 5回中山2日 の 2)
  name text,              -- レース名(一般競走は「3歳未勝利」など)
  post_time timestamptz,  -- 発走時刻
  distance integer,       -- 距離(メートル)
  surface text check (surface in ('芝','ダ','障')),
  heads integer check (heads between 1 and 18), -- 枠順確定後の頭数。確定前は null
  -- entries: 出馬表のみ(枠順未確定) / drawn: 枠順確定 / final: 着順確定 / cancelled: 開催中止
  status text not null default 'entries' check (status in ('entries','drawn','final','cancelled')),
  -- JRAのページを開くための cname。末尾の検証値を計算できないため、リンクをたどって得た値を保存して再利用する。
  card_cname text,
  odds_cname text,   -- 発売中は前売り・当日オッズのページ、結果確定後は確定オッズのページ
  result_cname text,
  -- 取り込み処理が最後に各ページを取得した時刻(取得間隔の判断に使う)
  card_fetched_at timestamptz,
  odds_fetched_at timestamptz,
  result_checked_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (track, date, race_no)
);

create index race_master_date_idx on public.race_master(date, post_time);

-- 出走馬。枠順確定前は馬番がないため、JRAの馬ID(馬名リンクの番号)を行の識別に使う。
create table public.race_entries (
  id uuid primary key default gen_random_uuid(),
  race_id uuid not null references public.race_master(id) on delete cascade,
  jra_horse_id text not null,
  horse_name text not null,
  waku integer check (waku between 1 and 8),         -- 枠順確定前は null
  horse_no integer check (horse_no between 1 and 18), -- 枠順確定前は null
  -- running: 出走 / scratched: 出走取消 / excluded: 競走除外
  status text not null default 'running' check (status in ('running','scratched','excluded')),
  win_odds numeric(6,1),      -- 単勝オッズ。発売中は最新値、確定後は確定オッズ
  popularity integer,         -- 単勝人気
  body_weight integer,        -- 当日馬体重(kg)
  body_weight_diff integer,   -- 前走比の増減(kg)
  finish_position integer check (finish_position between 1 and 18), -- 確定着順。競走中止などは null
  finish_note text,           -- 着順欄が数字でないときの表記(「中止」「失格」など)
  updated_at timestamptz not null default now(),
  unique (race_id, jra_horse_id)
);

create unique index race_entries_horse_no_key
  on public.race_entries(race_id, horse_no) where horse_no is not null;

-- 取り込み処理が、レースに属さないページ(メニュー・レース一覧)を最後に取得した時刻。
-- key は 'card_menu' / 'result_menu' / 'list:<cname>' など。取り込み処理だけが使う。
create table public.ingest_state (
  key text primary key,
  fetched_at timestamptz not null
);

alter table public.race_master enable row level security;
alter table public.race_entries enable row level security;
alter table public.ingest_state enable row level security; -- ポリシーなし = アプリからは読み書き不可

-- 読み取りはログイン中のユーザー全員(匿名ログインのゲストも authenticated)。書き込み用のポリシーは作らない。
create policy "race_master_read" on public.race_master for select to authenticated using (true);
create policy "race_entries_read" on public.race_entries for select to authenticated using (true);

create function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger race_master_touch before update on public.race_master
  for each row execute function public.touch_updated_at();
create trigger race_entries_touch before update on public.race_entries
  for each row execute function public.touch_updated_at();

-- オッズ・馬体重・結果の変更を画面へ配信する(Supabase Realtime。RLSの読み取り権限に従う)。
alter publication supabase_realtime add table public.race_master, public.race_entries;

-- ---------------------------------------------------------------------------
-- ユーザーのテーブルとの紐付け
-- ---------------------------------------------------------------------------

-- null のレースは従来どおりの手入力レース。
alter table public.races
  add column master_race_id uuid references public.race_master(id) on delete set null;

-- 同じレースを二重に選ばないようにする。
create unique index races_user_master_key
  on public.races(user_id, master_race_id) where master_race_id is not null;

-- 結果が自動判定か手入力か。自動判定は手入力した結果を上書きしない。
-- finish_position / popularity は「人気より走ったか」の判定用。自動判定でだけ入り、手入力レースでは null。
alter table public.results
  add column source text not null default 'manual' check (source in ('manual','auto')),
  add column finish_position integer check (finish_position between 1 and 18), -- 確定着順(競走中止・失格は null)
  add column popularity integer check (popularity between 1 and 18);           -- 単勝人気

-- アプリからの書き込みは常に manual にする。アプリはこの列を送らないため、
-- 自動判定の行をユーザーが直すと manual に切り替わり、以後は自動判定で上書きされない。
-- 自動判定(apply_official_results)だけがトランザクション内で paddock.auto_judge を立てて auto で書く。
-- 手で着順の区分を変えた場合、確定着順の数字は食い違うので消す(人気との比較の対象から外れる)。
create function public.results_set_source() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('paddock.auto_judge', true), '') = 'on' then
    new.source := 'auto';
  else
    new.source := 'manual';
    if new.finish_position is not null and new.finish is distinct from
       (case new.finish_position when 1 then '1着' when 2 then '2着' when 3 then '3着' else '着外' end) then
      new.finish_position := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger results_set_source before insert or update on public.results
  for each row execute function public.results_set_source();

-- ---------------------------------------------------------------------------
-- 結果の自動判定
-- ---------------------------------------------------------------------------

-- 単勝オッズを既存のオッズ帯に変換する。各帯は上限を含む(2.0倍は「~2.0」、20.0倍は「~20.0」)。
create function public.odds_band_for(odds numeric) returns text
language sql immutable as $$
  select case
    when odds is null then null
    when odds <= 2.0 then '~2.0'
    when odds <= 5.0 then '~5.0'
    when odds <= 10.0 then '~10.0'
    when odds <= 20.0 then '~20.0'
    else '20.0~'
  end;
$$;

-- 確定したレースの着順を、そのレースを選んだユーザーの results に書き込む。
-- p_user_race_id を渡すと、そのユーザーのレース1件だけを対象にする。
-- ・取消・除外の馬は結果を作らない(集計から外れる。馬券の返還と同じ扱い)
-- ・競走中止・失格など着順が数字でない馬は「着外」
-- ・source = 'manual' の行(ユーザーが入力・修正した結果)は変更しない
create function public.apply_official_results(p_master_race_id uuid, p_user_race_id uuid default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from race_master where id = p_master_race_id and status = 'final') then
    return;
  end if;

  perform set_config('paddock.auto_judge', 'on', true);

  insert into results (id, user_id, race_id, horse_no, finish, odds_band, finish_position, popularity)
  select
    r.id::text || ':' || e.horse_no,
    r.user_id,
    r.id,
    e.horse_no,
    case e.finish_position when 1 then '1着' when 2 then '2着' when 3 then '3着' else '着外' end,
    odds_band_for(e.win_odds),
    e.finish_position,
    e.popularity
  from races r
  join race_entries e on e.race_id = r.master_race_id
  where r.master_race_id = p_master_race_id
    and (p_user_race_id is null or r.id = p_user_race_id)
    and e.status = 'running'
    and e.horse_no is not null
  on conflict (id) do update
    set finish = excluded.finish, odds_band = excluded.odds_band,
        finish_position = excluded.finish_position, popularity = excluded.popularity
    where results.source = 'auto';

  perform set_config('paddock.auto_judge', '', true);
end;
$$;

-- アプリからは呼ばせない(トリガーと取り込み処理からのみ)。
revoke execute on function public.apply_official_results(uuid, uuid) from public, anon, authenticated;

-- 着順が確定した瞬間に、そのレースを選んだ全ユーザーへ反映する。
create function public.race_master_on_final() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform apply_official_results(new.id);
  return null;
end;
$$;

create trigger race_master_on_final
  after update of status on public.race_master
  for each row
  when (new.status = 'final' and old.status is distinct from 'final')
  execute function public.race_master_on_final();

-- 確定済みのレースを後から選んだ場合も、選んだ時点で結果を入れる。
create function public.races_on_link_master() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform apply_official_results(new.master_race_id, new.id);
  return null;
end;
$$;

create trigger races_on_link_master
  after insert or update of master_race_id on public.races
  for each row
  when (new.master_race_id is not null)
  execute function public.races_on_link_master();
