-- 観察の入力を「総合の印 + 注目ポイント(任意・複数)」に変える。
-- 注目ポイントは、総合の印をつけるときにどこを見て評価したか(馬体・気配・動き)。
-- 以前の馬体・気配・動きの印(body / demeanor / movement 列)は、アプリからは読み書きしなくなる。
-- 過去のデータを残すため列は消さない。
alter table public.observations
  add column focus text[] not null default '{}'
    check (focus <@ array['body','demeanor','movement']::text[]);
